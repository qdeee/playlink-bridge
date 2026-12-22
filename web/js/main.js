// Page boot: i18n, assets, then the game and camera modules (dynamic imports,
// so a broken module shows a plain error screen instead of a blank page).
//
// Fragment keys handled here (everything else is passed to the join parser):
//   demo=<screen>[:<variant>]   render one screen from its module's demos
//   demo                        list every demo
//   overlay=<id>[:<arg>]        with demo: also show an overlay
//                               (popup:<reason>[:reconnect], pause, leave,
//                               reconnecting, bad-connection)
//   debug=1                     show the log overlay
//   lang=<code>                 show the page in this language, whatever the phone's
//   rec=1                       the bridge records: send it the log, show the
//                               bug button (with demo: only the button)

import { h, clear } from './util/dom.js';
import { loadI18n } from './i18n/i18n.js';
import { neutralAssets } from './assets/assets.js';
import { createApp, createDemoGame, applyBodyDataset } from './ui/app.js';
import { createSound } from './ui/sound.js';
import { keepUnselected } from './ui/noselect.js';
import { loadScreen, screenGame, SCREEN_MODULES } from './ui/registry.js';
import { GAMES, GAME_IDS } from './games/index.js';

const LOCAL_KEYS = new Set(['demo', 'overlay', 'debug', 'g', 'rec', 'lang']);

// The bridge names the game in the join link (g=<id>); a link without it
// gets the first game of the table.
export { GAME_IDS };

export function parseFragment(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const out = { demo: null, overlay: null, debug: false, rec: false, lang: '', gameId: GAME_IDS[0], joinHash: '' };
  const rest = [];
  for (const part of raw.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = eq < 0 ? part : part.slice(0, eq);
    let value = eq < 0 ? '' : part.slice(eq + 1);
    try { value = decodeURIComponent(value); } catch { /* keep raw */ }
    if (!LOCAL_KEYS.has(key)) { rest.push(part); continue; }
    if (key === 'g' && GAME_IDS.includes(value)) out.gameId = value;
    if (key === 'debug') out.debug = value === '1' || value === 'true' || value === '';
    if (key === 'lang' && /^[a-z]{2,3}(-[a-z0-9]{2,4})?$/i.test(value)) out.lang = value;
    if (key === 'rec') out.rec = value === '1';
    if (key === 'demo') {
      if (!value) out.demo = { index: true, screen: null, variant: null };
      else {
        const i = value.indexOf(':');
        out.demo = { index: false, screen: i < 0 ? value : value.slice(0, i), variant: i < 0 ? null : value.slice(i + 1) };
      }
    }
    if (key === 'overlay' && value) {
      const [id, ...args] = value.split(':');
      out.overlay = { id, args };
    }
  }
  out.joinHash = rest.length ? `#${rest.join('&')}` : '';
  return out;
}

// A link without join keys (the page's bare address): the bridge that serves
// the page hands them out itself. Keys in the link still count, over those.
// The time in the address keeps every cache out of it.
export async function completeFragment(hash, fetchFn = globalThis.fetch, now = Date.now()) {
  const frag = parseFragment(hash);
  if (frag.demo || frag.joinHash) return frag;
  try {
    const signal = globalThis.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined;
    const res = await fetchFn(`join.json?${now}`, { cache: 'no-store', signal });
    const { join } = res.ok ? await res.json() : {};
    if (typeof join === 'string' && join) return parseFragment(`#${join}&${String(hash || '').replace(/^#/, '')}`);
  } catch { /* hosted elsewhere, or the bridge is not running */ }
  return frag;
}

export function shouldRegisterSw(loc) {
  if (!loc) return false;
  if (loc.protocol === 'https:') return true;
  return loc.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(loc.hostname);
}

// The demo view for #demo=screen[:variant] from a module's `demos` export.
export function demoView(screen, variant, demos) {
  const list = Array.isArray(demos) ? demos : [];
  const pick = (variant !== null && variant !== undefined ? list.find((d) => (d.variant || '') === variant) : null) || list[0] || null;
  return {
    screen,
    variant: pick ? pick.variant || '' : variant || '',
    data: pick && pick.data ? pick.data : {},
    seq: 1,
  };
}

// What a demo overlay request means for the demo game.
export function demoOverlay(overlay) {
  const res = { popup: null, overlays: [], local: null, lastRxAgo: 0 };
  if (!overlay) return res;
  const { id, args = [] } = overlay;
  if (id === 'popup') res.popup = { reason: args[0] || 'failed', reconnect: args.includes('reconnect') };
  else if (id === 'pause' || id === 'reconnecting') res.overlays = [{ id, data: {} }];
  else if (id === 'leave' || id === 'effects') res.local = id;
  else if (id === 'bad-connection') res.lastRxAgo = 9000;
  return res;
}

function simpleLog() {
  const entries = [];
  const subs = new Set();
  const add = (level) => (...args) => {
    const e = { t: Date.now(), level, msg: args.map(String).join(' ') };
    entries.push(e);
    if (entries.length > 500) entries.shift();
    for (const fn of subs) fn(e);
    const c = globalThis.console;
    if (c && c[level === 'debug' ? 'debug' : level]) c[level === 'debug' ? 'debug' : level](`[playlink] ${e.msg}`);
  };
  return {
    debug: add('debug'), info: add('info'), warn: add('warn'), error: add('error'),
    entries: () => entries.slice(),
    on(ev, fn) { if (ev === 'entry') subs.add(fn); return () => subs.delete(fn); },
  };
}

export function formatLogEntry(e) {
  if (e === null || e === undefined) return '';
  if (typeof e !== 'object') return String(e);
  const time = e.t ?? e.time ?? e.at;
  const stamp = typeof time === 'number' ? new Date(time).toISOString().slice(11, 23) : '';
  const level = e.level || e.lvl || '';
  const msg = e.msg !== undefined ? e.msg : e.message !== undefined ? e.message : e.text;
  const extra = e.data !== undefined ? ` ${safeJson(e.data)}` : '';
  return `${stamp} ${level} ${msg !== undefined ? String(msg) : safeJson(e)}${extra}`.trim();
}

function safeJson(v) {
  try { return JSON.stringify(v); } catch { return String(v); }
}

function mountDebugLog(log, i18n) {
  const list = h('ol', { class: 'debug-lines' });
  const panel = h('aside', { class: 'debug-log', attrs: { 'aria-label': i18n ? i18n.t('port.debugLog') : 'Log' } },
    h('button', { class: 'debug-toggle', type: 'button', text: 'log', on: { click: () => panel.classList.toggle('collapsed') } }),
    list);
  const add = (e) => {
    list.appendChild(h('li', { text: formatLogEntry(e) }));
    while (list.childNodes.length > 300) list.removeChild(list.firstChild);
    list.scrollTop = list.scrollHeight;
  };
  try { for (const e of log.entries()) add(e); } catch { /* no entries */ }
  try { log.on('entry', add); } catch { /* no events */ }
  document.body.appendChild(panel);
}

function showFatal(root, i18n, err, log) {
  if (log && log.error) log.error(`boot failed: ${err && err.message ? err.message : err}`);
  const t = (k, fb) => (i18n ? i18n.t(k) : fb);
  clear(root);
  root.appendChild(h('div', { class: 'app fatal' },
    h('main', { class: 'screen-host' },
      h('div', { class: 'stack center' },
        h('div', { class: 'panel', testid: 'boot-error' },
          h('h2', { class: 'title', text: t('port.loadError', 'The page could not start') }),
          h('p', { class: 'text', text: t('port.loadErrorHelp', 'Reload the page.') }),
          h('p', { class: 'small mono', text: String(err && err.message ? err.message : err) }),
          h('button', { class: 'btn btn-primary', testid: 'reload', type: 'button', text: 'Reload', on: { click: () => location.reload() } }))))));
  applyBodyDataset(document.body, { screen: 'error', variant: '', overlay: '' });
}

function mediaStub(log) {
  return {
    EFFECTS: [{ id: 0, name: 'None', key: 'CameraEffectName_None', kind: 'none' }],
    camera: {
      facing: 'user', active: false, canFlip: false, video: null,
      requestPermission: async () => false,
      start: async () => { throw new Error('no camera module'); },
      flip: async () => {}, release() {}, stopNow() {},
    },
    createRenderer() { throw new Error('no camera module'); },
    encodeJpeg: async () => { throw new Error('no camera module'); },
    placeholderPortrait: async () => { if (log && log.warn) log.warn('no camera module'); return new Uint8Array(0); },
  };
}

async function loadLog() {
  try {
    const mod = await import('./util/log.js');
    return mod.createLog({ capacity: 500 });
  } catch {
    return simpleLog();
  }
}

// A game's demo list: the shared screens and its own.
export function demoScreensFor(gameId, ids) {
  return ids.filter((id) => {
    const owner = screenGame(id);
    return !owner || owner === gameId;
  });
}

async function renderDemoIndex(root, i18n, gameId, lang = '') {
  const items = [];
  const g = `&g=${gameId}${lang ? `&lang=${lang}` : ''}`;
  for (const id of demoScreensFor(gameId, Object.keys(SCREEN_MODULES))) {
    let demos = [];
    try { demos = (await loadScreen(id)).demos || []; } catch { demos = null; }
    const links = demos === null
      ? [h('span', { class: 'small', text: 'missing' })]
      : (demos.length ? demos : [{ variant: '' }]).map((d) => h('a', {
        class: 'pill', attrs: { href: `#demo=${id}${d.variant ? `:${d.variant}` : ''}${g}` }, text: d.variant || 'default',
      }));
    items.push(h('li', {}, h('strong', { text: id }), ' ', ...links));
  }
  const overlays = ['popup:gamefull', 'popup:noaddress', 'popup:version', 'popup:onlyone', 'popup:notallowed', 'popup:failed',
    'popup:failed:reconnect', 'popup:nogame', 'popup:replaced', 'popup:shutdown', 'pause', 'leave', 'reconnecting', 'bad-connection'];
  items.push(h('li', {}, h('strong', { text: 'overlays' }), ' ',
    ...overlays.map((o) => h('a', { class: 'pill', attrs: { href: `#demo=holding:general&overlay=${o}${g}` }, text: o }))));
  clear(root);
  root.appendChild(h('div', { class: 'app demo-index' },
    h('main', { class: 'screen-host' },
      h('div', { class: 'stack' }, h('h2', { class: 'title', text: i18n.t('port.demoIndex') }), h('ul', { class: 'demo-list' }, ...items)))));
  applyBodyDataset(document.body, { screen: 'demo', variant: '', overlay: '' });
}

async function record(game, log) {
  try {
    const { startRecorder } = await import('./ui/recorder.js');
    startRecorder({ game, log });
  } catch (e) {
    log.warn(`recorder: ${e && e.message}`);
  }
}

export async function boot() {
  const root = document.getElementById('app') || document.body;
  const frag = await completeFragment(location.hash);
  const log = await loadLog();
  // a demo of a game's own screen is shown in that game's look
  if (frag.demo && frag.demo.screen && screenGame(frag.demo.screen)) frag.gameId = screenGame(frag.demo.screen);
  document.body.dataset.game = frag.gameId;
  keepUnselected(document);
  globalThis.addEventListener('error', (e) => log.error(`error: ${e && e.message}`));
  globalThis.addEventListener('unhandledrejection', (e) => log.error(`unhandled: ${e && e.reason && e.reason.message ? e.reason.message : e && e.reason}`));

  // a game's extracted strings and art are in a folder of the built page
  // named after it
  const page = GAMES[frag.gameId];
  const gameBase = `${page.id}/`;
  const texts = page.texts;
  const i18nBase = { base: gameBase, texts, lang: frag.lang };
  let i18n = null;
  try {
    i18n = await loadI18n(i18nBase);
  } catch (e) {
    log.warn(`i18n: ${e && e.message}`);
    i18n = await loadI18n({ fetch: async () => ({ ok: false }), texts, lang: frag.lang });
  }
  document.documentElement.lang = i18n.lang;
  document.documentElement.dir = i18n.dir;
  document.title = i18n.t('port.title');
  if (frag.debug) mountDebugLog(log, i18n);

  let assets;
  try {
    assets = await page.loadArt({ base: gameBase, body: document.body, locale: i18n.locale });
  } catch (e) {
    log.warn(`art: ${e && e.message}`);
    assets = neutralAssets();
  }
  assets.applyTheme(document.body);
  assets.fonts.load(document.documentElement).catch(() => {});
  log.info(`page lang ${i18n.lang} (${i18n.locale}), ${assets.mode} mode`);
  const sound = createSound({ assets, log });

  if (shouldRegisterSw(location) && navigator.serviceWorker && !frag.demo) {
    navigator.serviceWorker.register('sw.js').catch((e) => log.warn(`service worker: ${e && e.message}`));
  }

  if (frag.demo) {
    globalThis.addEventListener('hashchange', () => location.reload());
    if (frag.demo.index || !frag.demo.screen) {
      await renderDemoIndex(root, i18n, frag.gameId, frag.lang);
      return;
    }
    let mod = null;
    try { mod = await loadScreen(frag.demo.screen); } catch (e) { log.warn(`demo: ${e && e.message}`); }
    const view = demoView(frag.demo.screen, frag.demo.variant, mod && mod.demos);
    document.body.appendChild(h('a', {
      class: 'demo-back', testid: 'demo-back', attrs: { href: `#demo&g=${page.id}${frag.lang ? `&lang=${frag.lang}` : ''}` }, text: '\u2039 demo',
    }));
    const ov = demoOverlay(frag.overlay);
    let media;
    try {
      const mm = await import('./camera/media.js');
      media = mm.createMedia({ assets, log });
    } catch (e) {
      log.warn(`demo without camera module: ${e && e.message}`);
      media = mediaStub(log);
    }
    const game = createDemoGame({ view, popup: ov.popup, overlays: ov.overlays, log, lastRxAgo: ov.lastRxAgo });
    const app = createApp({ root, game, media, i18n, assets, log, sound });
    await app.start();
    if (ov.local) app.openOverlay(ov.local);
    if (ov.lastRxAgo) app.checkLink();
    if (frag.rec) await record(game, log);
    globalThis.playlinkDemo = { game, app };
    return;
  }

  let game;
  let media;
  let params = null;
  try {
    const def = await page.loadDef();
    const [gameMod, mediaMod, storageMod, clockMod, paramsMod] = await Promise.all([
      import('./game/game.js'),
      import('./camera/media.js'),
      import('./util/storage.js'),
      import('./util/clock.js'),
      import('./net/params.js'),
    ]);
    media = mediaMod.createMedia({ assets, log });
    game = gameMod.createGame({
      storage: storageMod.createStorage(undefined, def.storagePrefix),
      def,
      clock: clockMod.realClock,
      log,
      locale: i18n.locale,
    });
    params = frag.joinHash ? paramsMod.parseJoinParams(frag.joinHash) : null;
  } catch (e) {
    showFatal(root, i18n, e, log);
    return;
  }
  const app = createApp({ root, game, media, i18n, assets, log, sound });
  await app.start();
  if (frag.rec) await record(game, log);
  if (page.start) page.start({ game, body: document.body });
  globalThis.addEventListener('hashchange', () => {
    // a new QR code scanned while the page is open
    const next = parseFragment(location.hash);
    if (next.joinHash !== frag.joinHash || next.gameId !== frag.gameId) location.reload();
  });
  game.boot(params);
}

if (typeof document !== 'undefined' && typeof location !== 'undefined' && !globalThis.PLAYLINK_NO_BOOT) {
  boot().catch((e) => {
    const root = document.getElementById('app') || document.body;
    showFatal(root, null, e, null);
  });
}
