// The Frantics controller: one screen whose variant is the level state's
// UIState (see machine.js). A bar on top shows the player's crowns and
// coins; the rest of the screen is the one control the console asks for,
// as large as the screen allows: a button, a swipe pad, a launcher, tilt,
// the arena map, a player choice, or a note to look at the TV. A few levels
// have screens of their own: the auctions' bid, Trappy's trap grid, the
// fox's phone call of Secret, Walk's list of games.
//
// Our own look is drawn by css/frantics.css. The app's art, when the build
// unpacked it, replaces its colours, font and pictures slot by slot (art.js).

import { CATALOGUE } from '../catalogue.js';
import { EN, pickTexts } from '../texts.js';
import { NO_ART, slotBackground } from '../art.js';
import { ANIMALS, LEVELS, MODE, NO_PRACTICE, NO_SABOTAGE, SABOTAGES, pickSabotage } from '../machine.js';

export const demos = [
  { variant: 'LOOK_AT_TV', data: { level: 'Jog', me: 'a', state: { CoinsCount: 120, CrownsCount: 1 }, players: [{ guid: 'a', name: 'Me', me: true, avatarId: 5, colorId: 0 }] } },
  { variant: 'INTRO', data: { level: 'Chu', state: {}, players: [] } },
  { variant: 'ACTION_BUTTON', data: { level: 'Walk', state: { ActionButtonInteractable: true }, players: [] } },
  { variant: 'ACTION_SWIPE', data: { level: 'Jog', state: {}, players: [] } },
  { variant: 'ACTION_LAUNCHER', data: { level: 'Chair', state: { ActionLauncherInteractable: true }, players: [] } },
  { variant: 'BUTTON_STATE', data: { level: 'Chu', state: { GyroInputEnabled: true }, players: [] } },
  { variant: 'MINE_PLACEMENT', data: { level: 'Chair', state: { CurrentRound: 1 }, players: [] } },
  { variant: 'WAIT_FOR_OTHER_PLAYERS', data: { level: 'Jog', state: { CoinsCount: 40 }, players: [] } },
  { variant: 'MOVEMENT', data: { level: 'Bouncy', state: { GyroInputEnabled: true }, players: [] } },
  { variant: 'CALIBRATE', data: { level: 'Bouncy', state: {}, players: [] } },
  { variant: 'GENERIC_TIMER', data: { level: 'Hot', state: { GenericTimerEnabled: true, GenericTimerCooldown: 9 }, players: [] } },
  {
    variant: 'CHOOSE_ANIMAL',
    data: { level: 'Cust', me: 'a', state: { ClaimedAvatars: [3, 5, 9] }, players: [{ guid: 'a', name: 'Me', me: true, avatarId: 5 }] },
  },
  { variant: 'CUSTOMIZE_AVATAR', data: { level: 'Cust', state: {}, players: [] } },
  { variant: 'FINISHED', data: { level: 'Cust', state: {}, players: [] } },
  {
    variant: 'PLAYER_CHOICE',
    data: {
      level: 'Chu', state: {}, me: 'a',
      players: [{ guid: 'a', name: 'Me', me: true }, { guid: 'b', name: 'Alex' }, { guid: 'c', name: 'Sam' },
        { guid: 'd', name: 'Robin' }],
    },
  },
  { variant: 'WIN_ROUND', data: { level: 'Jog', state: { CrownsCount: 2 }, players: [] } },
  { variant: 'LOSE_ROUND', data: { level: 'Jog', state: {}, players: [] } },
  { variant: 'SABOTAGE_TIMER', data: { level: 'Jog', state: { SabotageCooldown: 6 }, players: [] } },
  { variant: 'AUCTION', data: { level: 'Auction', state: { Boosts: [4, 11, 0], CoinsCount: 120 }, players: [] } },
  { variant: 'BID_ITEM', data: { level: 'Auction', state: { Boosts: [4, 11, 0], Bid: 45, SelectedStand: 1, CoinsCount: 120 }, players: [] } },
  { variant: 'WIN', data: { level: 'Final', state: { Bid: 45, SelectedStand: 1 }, players: [] } },
  { variant: 'LOSE', data: { level: 'Final', state: { Bid: 45, SelectedStand: 1 }, players: [] } },
  {
    variant: 'PLACE_TRAPS',
    data: {
      level: 'Trappy', players: [],
      state: {
        FieldsSizeX: 5, FieldsSizeY: 9, TrapCount: 2, TrapToPlace: 0, PlayersPosition: [1, 0, 3, 0],
        BallonPosition: [2, 8], ObstaclesPosition: [0, 3, 4, 4], SpikesPosition: [2, 5],
      },
    },
  },
  { variant: 'REACHED_FINISH', data: { level: 'Hot', state: {}, players: [] } },
  { variant: 'FOX_CALL', data: { level: 'Secret', state: {}, players: [] } },
  {
    variant: 'FOX_TALK',
    data: { level: 'Secret', state: { MissionType: 0, TargetPlayerGuid: 'b', NextGameName: '' }, players: [{ guid: 'b', name: 'Alex' }] },
  },
  { variant: 'WAIT_FOR_ACCEPT_MESSAGE', data: { level: 'Secret', state: {}, players: [] } },
  { variant: 'WAIT_FOR_READ_MESSAGE', data: { level: 'Secret', state: { MissionType: 2 }, players: [] } },
  { variant: 'SHOW_GAMELIST', data: { level: 'Walk', state: { EnabledGamesIds: [10, 12, 15] }, players: [] } },
  { variant: 'SHOW_TACTICAL', data: { level: 'Walk', state: { TacticalGameKey: 'CHAIR', OtherPlayerGuid: 'b' }, players: [{ guid: 'a', name: 'Me', me: true }, { guid: 'b', name: 'Alex' }] } },
  { variant: 'WON_2CROWNS', data: { level: 'Prison', state: {}, players: [] } },
  { variant: 'WON_NOTHING', data: { level: 'Prison', state: {}, players: [] } },
];

const RINGS = ['MOVEMENT', 'CALIBRATE', 'BUTTON_STATE']; // the screens with a tilt ring of their own
const TILT_EVERY_MS = 33; // about as often as the app sends it
const LAUNCH_EVERY_MS = 50; // aim updates while the launcher is pulled

// Shake detection in the lobby, with the values of the app's lobby scene
// (CustScreenManager): a turn faster than 4 rad/s or a jolt of 4 m/s^2 beyond
// gravity counts as one shake, at most one every 0.25 s.
export const SHAKE = Object.freeze({ gyro: 4, accel: 4, minDelayMs: 250 });

// The arena map for placing a mine: the app draws each arena on a sheet
// 768 wide and 1024 tall and reports a tap as a fraction of that sheet.
export const MAP_ASPECT = 0.75;

// Which of the app's three arena maps a state shows, counted from 0. The
// console counts rounds from 1; like the app, anything else gets the first.
// IsTutorial has no say: the console sets it in real rounds too.
export function mapKey(s) {
  const n = ((s && s.CurrentRound) || 0) - 1;
  return n >= 0 && n < 3 ? n : 0;
}

// Whether a mine may go at a point of the map (0..1 from its bottom-left
// corner). mask is { width, height, data } with RGBA bytes, white where a
// mine may go; without a mask anywhere will do.
export function maskAllows(mask, x, y) {
  if (!mask || !mask.data) return true;
  const px = Math.min(mask.width - 1, Math.max(0, Math.floor(x * mask.width)));
  const py = Math.min(mask.height - 1, Math.max(0, Math.floor((1 - y) * mask.height)));
  return mask.data[(py * mask.width + px) * 4] > 127;
}

// Reads a mask picture into pixels; null when it cannot be read.
function loadMask(url) {
  return new Promise((resolve) => {
    const doc = globalThis.document;
    if (!url || !doc || typeof globalThis.Image !== 'function') return resolve(null);
    const img = new globalThis.Image();
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const c = doc.createElement('canvas');
        c.width = 192; // plenty for a fingertip
        c.height = Math.max(1, Math.round((192 * img.naturalHeight) / (img.naturalWidth || 1)));
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve({ width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data });
      } catch {
        resolve(null);
      }
    };
    img.src = url;
  });
}

// How the app turns gravity into steering: a phone held at 40 degrees is
// neutral, a tilt away from that counts 1.75 times, and small ones not at all.
// Levels steered left and right only ignore the other axis. holdS: how long
// the dot must stay in the middle when calibrating.
export const STEER = Object.freeze({ neutralDeg: 40, gain: 1.75, dead: 0.35, full: 0.4, faceDown: -0.5, holdS: 1.7, average: 4 });
const SIDEWAYS = ['Bouncy', 'Flap', 'Rocket'];

// g: gravity from gravityOf() -> { x, y, upsideDown } as the console wants it.
export function steer(g, level = '') {
  const a = STEER.neutralDeg * Math.PI / 180;
  const clamp = (v) => Math.max(-1, Math.min(1, v * STEER.gain));
  let x = clamp(g.x);
  let y = SIDEWAYS.includes(level) ? 0 : clamp(g.y * Math.cos(a) - g.z * Math.sin(a));
  const t = Math.max(0, Math.min(1, (Math.hypot(x, y) - STEER.dead) / (STEER.full - STEER.dead)));
  const k = t * t * (3 - 2 * t);
  x = x * k || 0;
  y = y * k || 0;
  return { x, y, upsideDown: clamp(g.y * Math.sin(a) + g.z * Math.cos(a)) > STEER.faceDown };
}

// True when a devicemotion event is a shake.
export function isShake(e) {
  const r = e && e.rotationRate;
  if (r && r.alpha != null) {
    const radPerS = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0) * Math.PI / 180;
    if (radPerS > SHAKE.gyro) return true;
  }
  const a = e && e.acceleration;
  if (a && a.x != null) return Math.hypot(a.x || 0, a.y || 0, a.z || 0) > SHAKE.accel;
  return false;
}

// Gravity in the screen's axes (right, up, towards the player), -1..1 each,
// from a devicemotion event. iOS reports it as it is, other systems with the
// opposite sign, as the web standard has it.
export function gravityOf(e, angle = 0, ios = true) {
  const g = e && (e.accelerationIncludingGravity || null);
  if (!g || g.x == null || g.y == null) return null;
  const clamp = (v) => Math.max(-1, Math.min(1, (ios ? v : -v) / 9.81));
  let x = clamp(g.x);
  let y = clamp(g.y);
  const a = ((Math.round(angle / 90) % 4) + 4) % 4; // screen rotation
  for (let i = 0; i < a; i++) [x, y] = [-y, x];
  return { x, y, z: clamp(g.z || 0) };
}

// A tap on the arena map -> 0..1 from its bottom-left corner.
export function mapPoint(clientX, clientY, rect) {
  const x = (clientX - rect.left) / (rect.width || 1);
  const y = 1 - (clientY - rect.top) / (rect.height || 1);
  const c = (v) => Math.max(0, Math.min(1, v));
  return { x: c(x), y: c(y) };
}

// The launcher: the pull from the centre, as a fraction of the pad's
// half-size, capped at 1. The app sends the way to the finger (y up); the
// console shoots the opposite way.
export function launchVector(dx, dy, rect) {
  const r = Math.min(rect.width, rect.height) / 2 || 1;
  let x = dx / r;
  let y = -dy / r; // screen y grows downwards
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  return { x, y, power: Math.min(1, len) };
}

// State properties of single levels that shape their screens.
const LEVEL_SHAPING = ['Bid', 'Boosts', 'MoneyForBidding', 'SelectedStand', 'FieldsSizeX', 'FieldsSizeY', 'TrapCount',
  'TrapToPlace', 'PlayersPosition', 'BallonPosition', 'ObstaclesPosition', 'SpikesPosition', 'UseProgressButton',
  'ProgressButtonDuration', 'MissionType', 'NextGameName', 'TargetPlayerGuid', 'EnabledGamesIds',
  'SabotageCooldown', 'SabotagesDisabled', 'ClaimedAvatars', 'TacticalGameKey', 'OtherPlayerGuid'];
// Who is still in the round matters only where one of them is chosen.
// Elsewhere somebody dropping out must not restart a running timer or
// replace the button under a finger.
const CHOICES = ['PLAYER_CHOICE', 'DEAD', 'DEAD_STATE'];
const CHOICE_SHAPING = ['AlivePlayerGUIDs', 'IngamePlayerGUIDs'];

const plain = (v) => (v && typeof v === 'object' && v.length !== undefined ? Array.from(v) : v === undefined ? null : v);

// What the controls depend on; the controls are rebuilt only when it changes.
export function controlsKey(variant, s, players) {
  if (variant === 'CHOOSE_ANIMAL') return variant; // refreshed in place, see animalChoice
  return [variant, !!s.MustPressReady, !!s.GyroInputEnabled, !!s.ActionButtonInteractable,
    !!s.ActionLauncherInteractable, !!s.GenericTimerEnabled, s.GenericTimerCooldown || 0, s.CurrentRound || 0,
    !!s.IsTutorial,
    (players || []).map((p) => p.guid + (p.photoUrl ? '+' : '') + (p.me ? '@' + p.avatarId + '/' + p.colorId : '')).join(','),
    variant === 'AUCTION' ? s.CoinsCount || 0 : 0, // the most one can bid
    JSON.stringify([...LEVEL_SHAPING, ...(CHOICES.includes(variant) ? CHOICE_SHAPING : [])].map((k) => plain(s[k])))].join('|');
}

// Whom the player choice offers: the others still in the round when the
// state names them, otherwise everybody else.
// A player who is out picks whom to sabotage, once the console allows it. It
// has no state of its own for that: it only says "out", again after each wait.
export function canSabotage(d) {
  const s = (d && d.state) || {};
  return !!SABOTAGES[d && d.level] && s.SabotagesDisabled === false
    && !!(s.AlivePlayerGUIDs && s.AlivePlayerGUIDs.length) && choosable(d).length > 0;
}

export function choosable(d) {
  const s = (d && d.state) || {};
  const others = ((d && d.players) || []).filter((p) => !p.me && p.guid !== d.me);
  for (const list of [s.AlivePlayerGUIDs, s.IngamePlayerGUIDs]) {
    if (list && list.length) return others.filter((p) => Array.from(list).includes(p.guid));
  }
  return others;
}

// The most a player can bid: the level's allowance when it gives one,
// otherwise the player's coins.
export function bidLimit(s) {
  return Math.max(0, (s && (s.MoneyForBidding > 0 ? s.MoneyForBidding : s.CoinsCount)) || 0);
}

// Trappy sends positions as bytes: x, y, x, y, ...
export function fieldsOf(bytes) {
  const b = bytes ? Array.from(bytes) : [];
  const out = [];
  for (let i = 0; i + 1 < b.length; i += 2) out.push({ x: b[i], y: b[i + 1] });
  return out;
}

// Trappy's grid: its size and what stands on each field ('' when free).
export function trapGrid(s) {
  const w = (s && s.FieldsSizeX) || 0;
  const h = (s && s.FieldsSizeY) || 0;
  const on = new Map();
  const put = (bytes, what) => { for (const f of fieldsOf(bytes)) on.set(f.x + ',' + f.y, what); };
  put(s && s.SpikesPosition, 'spikes');
  put(s && s.ObstaclesPosition, 'obstacle');
  put(s && s.BallonPosition, 'balloon');
  put(s && s.PlayersPosition, 'player');
  return { w, h, at: (x, y) => on.get(x + ',' + y) || '' };
}

// Whether a trap may go on a field, by the app's rule: a free field that is
// neither in the two rows at the start nor in the last row.
export function trapAllowed(grid, x, y) {
  if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return false;
  return y > 1 && y !== grid.h - 1 && !grid.at(x, y);
}

// Whether the console listens to the tilt. It also says so in levels that
// have no message for it (Chair).
export function wantsTilt(level, s) {
  const messages = CATALOGUE.levels[level];
  return !!s.GyroInputEnabled && (!messages || messages.includes('GyroAxisMessage'));
}

function ownText(ctx, key) {
  const locale = (ctx.i18n && ctx.i18n.locale) || (typeof navigator !== 'undefined' ? navigator.language : 'en');
  const t = pickTexts(locale);
  return t[key] !== undefined ? t[key] : EN[key] !== undefined ? EN[key] : key;
}

// The pictures the app's layout is built from (see SLOTS in art.js).
const FRAME = ['topBar', 'tabLeft', 'tabRight', 'buttonBase', 'wideButton', 'wideBase', 'roundButton',
  'timer', 'timerHand', 'panel', 'marker', 'ring', 'aimRing'];
// More of them, for single screens: used when there, not required.
const FRAME_EXTRA = ['roundBase', 'slider', 'sliderHandle', 'tag', 'howPanel', 'playerButton', 'nameTag',
  'aimHead', 'aimShaft', 'tiltDots', 'tiltLine', 'tiltLineDots', 'knob', 'tiltDot'];

// Where the stones of Trappy's field sit on the app's drawing of it (the
// trapMap picture), as fractions of the drawing: five columns, nine rows.
export const TRAP_MAP = Object.freeze({ w: 5, h: 9, left: 0.2185, top: 0.1402, width: 0.5559, height: 0.7459 });

const buzz = (ms) => {
  if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms);
};

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const art = (ctx.assets && ctx.assets.frantics && ctx.assets.frantics.art) || NO_ART;

  // The wording: the app's where the build took it, otherwise our own.
  const ft = (c, key) => art.texts.ui[key] || ownText(c, key);
  const locale = (ctx.i18n && ctx.i18n.locale) || '';

  // Plays a sound of the art until the screen changes. Like the page's
  // other sounds it needs the tap on PLAY that unlocked audio.
  function playSound(url, { loop = false, onEnd = null } = {}) {
    const s = ctx.sound;
    if (!url || !s || !s.unlocked || s.muted || typeof globalThis.Audio !== 'function') return false;
    try {
      const a = new globalThis.Audio(url);
      a.loop = loop;
      if (onEnd) a.addEventListener('ended', onEnd);
      const r = a.play();
      if (r && typeof r.catch === 'function') r.catch(() => {});
      cleanup.push(() => { try { a.pause(); } catch { /* gone already */ } });
      return true;
    } catch {
      return false;
    }
  }

  // Shows a picture of the art on an element; false without the art.
  const paint = (target, slot, ...more) => {
    const url = art.image(slot, ...more);
    return slotBackground(target, url, art.tinted(url));
  };

  // A counter of the top bar: its picture and its number.
  function counter(cls, slot, testid) {
    const pic = h('i', { class: 'fr-count-pic' });
    paint(pic, slot);
    const n = h('b', { testid });
    return { n, box: h('span', { class: 'fr-count ' + cls }, pic, n) };
  }
  const crowns = counter('fr-crowns', 'crown', 'fr-crowns');
  const coins = counter('fr-coins', 'coin', 'fr-coins');
  // "How to play" for the level, when the build took it from the app
  const help = h('button', { class: 'fr-help', type: 'button', testid: 'fr-help', text: '?' });
  help.hidden = true;
  // the app's bar also names the game and shows who plays; our own look
  // leaves both out (CSS)
  const barTitle = h('span', { class: 'fr-bar-title', text: art.texts.ui.title || 'Frantics' });
  const portrait = h('i', { class: 'fr-portrait', testid: 'fr-portrait' });
  const bar = h('div', { class: 'fr-bar' }, portrait, barTitle, crowns.box, help, coins.box);
  const body = h('div', { class: 'fr-body' });
  const root = h('div', { class: 'fr' }, bar, body);
  root.dataset.look = art.has ? 'app' : 'own';
  // The app's own layout needs its frame: the bar, the button's clay and
  // so on. A build that has them hands them to the stylesheet, which then
  // places the controls where the app does; an older build keeps our layout.
  for (const slot of [...FRAME, ...FRAME_EXTRA]) {
    const url = art.image(slot);
    if (url) root.style.setProperty('--fr-pic-' + slot, 'url("' + url + '")');
  }
  root.dataset.layout = FRAME.every((slot) => art.image(slot)) ? 'app' : 'own';
  const appLayout = root.dataset.layout === 'app';
  paint(root, 'background');
  el.appendChild(root);

  let key = null;
  let cleanup = [];
  let helpOpen = false;
  let helpLevel = '';
  help.addEventListener('click', () => {
    helpOpen = !helpOpen;
    key = null;
    update(view);
  });
  let tiltOn = false;
  let lastTilt = 0;
  let tiltDot = null;
  let tiltLinear = false;
  let calibration = null; // takes each reading while calibrating
  let level = '';
  let shakeOn = false;
  let picking = false; // lobby: the grid of animals is open
  let shaped = false; // lobby: the player is happy with the avatar's shape
  let lastShake = 0;
  let pulseTarget = null;
  let refresh = null; // brings the controls up to date without rebuilding them

  // ---------------------------------------------------------------- motion

  function onMotion(e) {
    const now = Date.now();
    if (now - lastTilt < TILT_EVERY_MS) return;
    const angle = (globalThis.screen && screen.orientation && screen.orientation.angle) || 0;
    const DM = globalThis.DeviceMotionEvent;
    const g = gravityOf(e, angle, !!DM && typeof DM.requestPermission === 'function');
    if (!g) return;
    lastTilt = now;
    const v = steer(g, level);
    game.actions.frTilt(v.x, v.y, v.upsideDown);
    if (calibration) calibration(v, now);
    else moveDot(v);
  }

  // The dot in the ring: in the middle when neutral, at the rim at full tilt.
  function moveDot(v) {
    if (!tiltDot) return;
    const k = 36 / Math.max(1, Math.hypot(v.x, v.y));
    tiltDot.style.left = `${50 + v.x * k}%`;
    tiltDot.style.top = `${50 - v.y * k}%`;
  }

  // Plays a one-off CSS animation again from its start.
  function restart(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }

  function pulse() {
    if (!pulseTarget) return;
    pulseTarget.classList.remove('fr-pulse');
    void pulseTarget.offsetWidth; // restart the animation
    pulseTarget.classList.add('fr-pulse');
  }

  function onShake(e) {
    const now = Date.now();
    if (now - lastShake < SHAKE.minDelayMs || !isShake(e)) return;
    lastShake = now;
    game.actions.frCustomize();
    pulse();
  }

  // iOS asks for motion access, and only from a tap.
  async function motionAllowed() {
    const DM = globalThis.DeviceMotionEvent;
    if (!DM) return false;
    if (typeof DM.requestPermission !== 'function') return true;
    try {
      return (await DM.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }

  async function startShake() {
    if (shakeOn || !(await motionAllowed())) return;
    globalThis.addEventListener('devicemotion', onShake);
    shakeOn = true;
  }

  function stopShake() {
    if (!shakeOn) return;
    globalThis.removeEventListener('devicemotion', onShake);
    shakeOn = false;
  }

  async function startTilt() {
    if (!(await motionAllowed())) return false;
    if (!tiltOn) {
      globalThis.addEventListener('devicemotion', onMotion);
      tiltOn = true;
    }
    return true;
  }

  function stopTilt() {
    if (!tiltOn) return;
    globalThis.removeEventListener('devicemotion', onMotion);
    tiltOn = false;
  }

  // ---------------------------------------------------------------- pieces

  const say = (k, cls = '') => h('p', { class: ('fr-say ' + cls).trim(), text: ft(ctx, k) });
  const hint = (k) => h('p', { class: 'fr-hint', text: ft(ctx, k) });

  function picture(slot, cls) {
    const p = h('div', { class: 'fr-pic ' + cls });
    paint(p, slot);
    return p;
  }

  // Paper bits that fall over a win.
  function confetti() {
    const box = h('div', { class: 'fr-confetti' });
    for (let i = 0; i < 28; i++) {
      const bit = h('i');
      bit.style.setProperty('--x', String((i * 37) % 100));
      bit.style.setProperty('--d', String((i * 53) % 17));
      bit.style.setProperty('--c', String(i % 4));
      box.appendChild(bit);
    }
    return box;
  }

  // A wide button for one-off answers: ready, skip, confirm.
  function wide(k, onClick, testid, cls = '') {
    const b = h('button', { class: ('fr-wide ' + cls).trim(), type: 'button', testid, text: ft(ctx, k) });
    b.addEventListener('click', () => {
      buzz(15);
      onClick();
    });
    return b;
  }

  // A round button that says what it does with a picture: answer, hang up.
  function round(k, slot, onClick, testid, cls = '') {
    const pic = h('i', { class: 'fr-round-pic' });
    paint(pic, slot);
    const b = h('button', { class: ('fr-round ' + cls).trim(), type: 'button', testid }, pic);
    b.setAttribute('aria-label', ft(ctx, k));
    b.addEventListener('click', () => {
      buzz(15);
      onClick();
    });
    return b;
  }

  // The big round button. hold: reports press and release (ButtonDown/Up);
  // otherwise each tap calls onTap.
  // fill: seconds the console wants it held; the button fills up meanwhile.
  function bigButton(k, { hold = false, onTap = null, enabled = true, testid = 'fr-button', level = '', fill = 0 } = {}) {
    const face = h('span', { class: 'fr-big-face' });
    if (fill > 0) {
      const f = h('i', { class: 'fr-big-fill' });
      f.style.setProperty('--fr-fill-s', fill + 's');
      face.appendChild(f);
    }
    const label = h('span', { class: 'fr-big-label', text: ft(ctx, k) });
    // a picture says what the button does; its word stays for screen readers
    const icon = h('span', { class: 'fr-big-icon' });
    const hasIcon = paint(icon, 'buttonIcon', level);
    const b = h('button', { class: 'fr-big', type: 'button', testid }, face, hasIcon ? icon : label);
    if (hasIcon) b.setAttribute('aria-label', ft(ctx, k));
    if (paint(face, 'button')) b.classList.add('pictured');
    if (!enabled) {
      b.disabled = true;
      b.classList.add('off');
      return b;
    }
    let down = false;
    const press = (e) => {
      e.preventDefault();
      if (down) return;
      down = true;
      b.classList.add('down');
      buzz(20);
      if (hold) game.actions.frButton(0, true);
      else if (onTap) onTap();
    };
    const release = () => {
      if (!down) return;
      down = false;
      b.classList.remove('down');
      if (hold) game.actions.frButton(0, false);
    };
    b.addEventListener('pointerdown', press);
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('pointerleave', release);
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') press(e); });
    b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') release(); });
    cleanup.push(release);
    return b;
  }

  // The swipe pad: the drag from press to release, in device pixels.
  function swipePad() {
    const trail = h('div', { class: 'fr-trail' });
    const arrows = h('span', { class: 'fr-pad-arrows' });
    paint(arrows, 'padIcon');
    const p = h('div', { class: 'fr-pad', testid: 'fr-pad' }, arrows, trail,
      h('span', { class: 'fr-pad-label', text: ft(ctx, 'swipe') }));
    paint(p, 'pad');
    let start = null;
    p.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY };
      if (p.setPointerCapture) p.setPointerCapture(e.pointerId);
      trail.classList.remove('fr-fly');
      trail.style.opacity = '0';
    });
    p.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const r = p.getBoundingClientRect();
      trail.style.left = `${start.x - r.left}px`;
      trail.style.top = `${start.y - r.top}px`;
      trail.style.width = `${Math.hypot(dx, dy)}px`;
      trail.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      trail.style.opacity = '1';
    });
    p.addEventListener('pointerup', (e) => {
      if (!start) return;
      const dpr = globalThis.devicePixelRatio || 1;
      const dx = e.clientX - start.x;
      const dy = start.y - e.clientY;
      start = null;
      if (Math.hypot(dx, dy) < 12) {
        trail.style.opacity = '0';
        return; // a tap, not a swipe
      }
      buzz(25);
      game.actions.frSwipe(dx * dpr, dy * dpr);
      void trail.offsetWidth;
      trail.classList.add('fr-fly');
    });
    p.addEventListener('pointercancel', () => { start = null; trail.style.opacity = '0'; });
    return p;
  }

  // The launcher: pull back from the centre and let go. The aim goes to the
  // console while pulling (Launch false), the shot on release (Launch true).
  function launcher(enabled) {
    const band = h('div', { class: 'fr-band' });
    const knob = h('div', { class: 'fr-knob' });
    const power = h('div', { class: 'fr-power' });
    const p = h('div', { class: 'fr-launcher' + (enabled ? '' : ' off'), testid: 'fr-launcher' },
      h('div', { class: 'fr-target' }), power, band, knob, h('span', { class: 'fr-pad-label', text: ft(ctx, enabled ? 'launch' : 'launchWait') }));
    paint(p, 'pad');
    paint(knob, 'knob');
    // the app's handle: a bar from the knob to the finger that is pulling it
    const aim = h('i', { class: 'fr-aim' }, h('i', { class: 'fr-aim-shaft' }), h('i', { class: 'fr-aim-head' }));
    if (appLayout && art.image('aimHead') && art.image('aimShaft')) {
      p.insertBefore(aim, knob);
      // while idle a ghost of the arrow's head drifts off, as in the app
      if (enabled) p.insertBefore(h('i', { class: 'fr-aim-ghost' }), knob);
    }
    if (!enabled) return p;
    let start = null;
    let last = 0;
    const reset = () => {
      knob.style.transform = '';
      band.style.width = '0';
      power.style.transform = 'translate(-50%, -50%) scale(0)';
      aim.style.transform = 'rotate(0rad) scale(0)';
      aim.style.height = '0';
    };
    p.addEventListener('pointerdown', (e) => {
      const r = p.getBoundingClientRect();
      start = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      if (p.setPointerCapture) p.setPointerCapture(e.pointerId);
      p.classList.add('pulling');
    });
    p.addEventListener('pointermove', (e) => {
      if (!start) return;
      const r = p.getBoundingClientRect();
      let dx = e.clientX - start.x;
      let dy = e.clientY - start.y;
      const v = launchVector(dx, dy, r);
      const max = Math.min(r.width, r.height) / 2;
      const len = Math.hypot(dx, dy);
      if (len > max) {
        dx = (dx / len) * max;
        dy = (dy / len) * max;
      }
      if (!aim.parentNode) knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      band.style.width = `${Math.hypot(dx, dy)}px`;
      band.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      power.style.transform = `translate(-50%, -50%) scale(${v.power})`;
      aim.style.height = `${Math.hypot(dx, dy)}px`;
      aim.style.transform = `rotate(${Math.atan2(dx, -dy)}rad)`;
      const now = Date.now();
      if (now - last >= LAUNCH_EVERY_MS) {
        last = now;
        game.actions.frLaunch(v.x, v.y, false);
      }
    });
    p.addEventListener('pointerup', (e) => {
      if (!start) return;
      const v = launchVector(e.clientX - start.x, e.clientY - start.y, p.getBoundingClientRect());
      start = null;
      p.classList.remove('pulling');
      reset();
      if (v.power < 0.15) {
        game.actions.frLaunch(0, 0, false); // let go without a pull: no shot
        return;
      }
      buzz(40);
      game.actions.frLaunch(v.x, v.y, true);
    });
    p.addEventListener('pointercancel', () => {
      start = null;
      p.classList.remove('pulling');
      reset();
      game.actions.frLaunch(0, 0, false);
    });
    return p;
  }

  // The tilt indicator, and the one tap iOS needs before it shares motion.
  function tiltPanel() {
    const dot = h('div', { class: 'fr-tilt-dot' });
    const ring = h('div', { class: 'fr-tilt-ring', testid: 'fr-tilt' }, h('div', { class: 'fr-tilt-cross' }), dot);
    paint(ring, 'tiltRing');
    paint(dot, 'tiltDot');
    // levels steered left and right only get the app's groove, not its ring
    tiltLinear = appLayout && art.howToPlay(level).includes('gyro2d') && !!art.image('tiltLine');
    const out = h('div', { class: 'fr-tilt' + (tiltOn ? ' on' : '') + (tiltLinear ? ' linear' : '') }, ring);
    if (tiltOn) {
      tiltDot = dot;
      out.appendChild(hint('tiltOn'));
      return out;
    }
    out.appendChild(hint('tiltWhy'));
    out.appendChild(wide('tiltStart', async () => {
      if (await startTilt()) {
        key = null;
        update(view);
      }
    }, 'fr-tilt-start', 'accent'));
    // where no permission is needed, motion starts at once
    const DM = globalThis.DeviceMotionEvent;
    if (DM && typeof DM.requestPermission !== 'function') {
      startTilt().then((ok) => {
        if (ok) {
          key = null;
          update(view);
        }
      });
    }
    return out;
  }

  // Calibrating, as in the app: the dot follows the tilt, and holding it in
  // the middle for a moment is all it takes. A button only where there is no
  // sensor to go by.
  function calibrate() {
    const panel = tiltPanel();
    const ring = panel.firstChild;
    const goal = h('div', { class: 'fr-goal' });
    ring.insertBefore(goal, ring.lastChild);
    const out = [say('calibrate', 'small'), hint('calibrateHow'), panel];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      ring.classList.add('done');
      buzz(60);
      game.actions.frCalibrated(0);
    };
    const recent = [];
    let since = 0;
    calibration = (v, now) => {
      recent.push(v);
      if (recent.length > STEER.average) recent.shift();
      const mid = (k) => recent.reduce((sum, r) => sum + r[k], 0) / recent.length;
      const at = { x: mid('x'), y: mid('y') };
      moveDot(at);
      const held = Math.abs(at.x) < 0.001 && Math.abs(at.y) < 0.001;
      if (!held) since = 0;
      else if (!since) since = now;
      const p = done ? 1 : held ? Math.min(1, (now - since) / (STEER.holdS * 1000)) : 0;
      goal.style.setProperty('--fr-held', String(p));
      if (p >= 1) finish();
    };
    if (tiltOn) {
      const button = wide('calibrateButton', finish, 'fr-calibrate', 'accent');
      button.hidden = true;
      const t = setTimeout(() => { button.hidden = recent.length > 0; }, 2500);
      cleanup.push(() => clearTimeout(t));
      out.push(button);
    }
    cleanup.push(() => { calibration = null; });
    return out;
  }

  // Chair: tap the arena map where the mine goes, then confirm.
  function minePlacement(level, round) {
    const mark = h('div', { class: 'fr-mine' });
    paint(mark, 'mine', level, round);
    const map = h('div', { class: 'fr-map', testid: 'fr-map' }, h('div', { class: 'fr-map-grid' }), mark);
    if (paint(map, 'chairMap', level, round)) map.classList.add('pictured');
    let chosen = null;
    let mask = null;
    let live = true;
    cleanup.push(() => { live = false; });
    loadMask(art.image('chairMask', level, round)).then((m) => { if (live) mask = m; });
    const confirm = wide('mineConfirm', () => {
      if (!chosen || map.classList.contains('done')) return;
      game.actions.frMinimap(chosen.x, chosen.y);
      confirm.disabled = true;
      map.classList.add('done');
    }, 'fr-mine-confirm', 'accent');
    confirm.disabled = true;
    map.addEventListener('pointerdown', (e) => {
      if (map.classList.contains('done')) return;
      const at = mapPoint(e.clientX, e.clientY, map.getBoundingClientRect());
      if (!maskAllows(mask, at.x, at.y)) {
        // not on the arena: the app refuses the spot too
        map.classList.remove('fr-no');
        void map.offsetWidth;
        map.classList.add('fr-no');
        buzz([20, 40, 20]);
        return;
      }
      chosen = at;
      mark.style.left = `${chosen.x * 100}%`;
      mark.style.top = `${(1 - chosen.y) * 100}%`;
      map.classList.add('marked');
      confirm.disabled = false;
      buzz(15);
    });
    return [say('minePlace', 'small'), h('div', { class: 'fr-map-fit' }, map), confirm];
  }

  // A countdown ring from the console's timer.
  function timer(seconds, onDone = null) {
    const total = Math.max(0, Math.ceil(seconds || 0));
    const n = h('span', { class: 'fr-timer-n' });
    const ring = h('div', { class: 'fr-timer', testid: 'fr-timer' }, h('i', { class: 'fr-timer-hand' }), n);
    let left = total;
    let told = false;
    const tick = () => {
      n.textContent = String(left);
      ring.style.setProperty('--fr-timer-p', String(total ? left / total : 0));
      if (left > 0) left -= 1;
      else if (onDone && !told) {
        told = true;
        onDone();
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    cleanup.push(() => clearInterval(t));
    return ring;
  }

  // A boost (an auction lot, a sabotage) as the app names and draws it.
  const boostName = (type) => art.texts.boosts[type] || ownText(ctx, 'sab' + type);
  function boostPicture(type, cls = 'fr-boost') {
    const p = h('i', { class: cls });
    return paint(p, 'boost', type) ? p : null;
  }

  // The level's controls as the app's how-to-play panel lists them: a
  // picture of each and what it does.
  function howToPlay(level) {
    const rows = [];
    art.howToPlay(level).forEach((kind, i) => {
      const text = art.texts.howToPlay[level + '-' + i];
      if (!text) return;
      const pic = h('i', { class: 'fr-how-pic' });
      const slot = { button: 'buttonIcon', gyro2d: 'tiltSide', gyro3d: 'tiltAny', drag: 'knob', swipe: 'padIcon' }[kind];
      if (slot) paint(pic, slot, level);
      rows.push(h('div', { class: 'fr-how-row' }, pic, h('span', { text })));
    });
    return rows.length ? h('div', { class: 'fr-how', testid: 'fr-how-to-play' }, ...rows) : null;
  }

  // Which game this is and how it is won, in the app's words.
  function aboutLevel(level) {
    const title = art.texts.titles[level];
    const how = art.texts.howToWin[level];
    return [title ? h('p', { class: 'fr-say fr-title', testid: 'fr-title', text: title }) : null,
      how ? h('p', { class: 'fr-hint', testid: 'fr-how', text: how }) : null, howToPlay(level)];
  }

  // Pick a player, then accept. The app tells the console of both steps
  // (see frChoose in machine.js). In most levels the pick is the target of
  // a sabotage, which the phone chooses as the app does; in Hot and Rocket
  // it is who gets a part.
  function playerChoice(d) {
    const s = d.state || {};
    const gift = d.level === 'Hot' || d.level === 'Rocket';
    const sabotage = gift ? NO_SABOTAGE : pickSabotage(d.level, !!s.IsTutorial);
    const grid = h('div', { class: 'fr-players' });
    let chosen = null;
    let sent = false;
    const accept = wide(gift ? 'give' : 'accept', () => {
      if (!chosen || sent) return;
      sent = true;
      accept.disabled = true;
      grid.classList.add('done');
      game.actions.frChoose(chosen, true, sabotage);
    }, 'fr-choice-accept', 'accent');
    accept.disabled = true;
    for (const p of choosable(d)) {
      const face = p.photoUrl
        ? h('img', { attrs: { src: p.photoUrl, alt: '' } })
        : h('span', { class: 'fr-noface', text: (p.name || '?').slice(0, 1) });
      const b = h('button', { class: 'fr-player', type: 'button', testid: 'fr-player-' + p.guid }, face,
        h('span', { class: 'fr-player-name', text: p.name || '?' }));
      b.addEventListener('click', () => {
        if (sent) return;
        buzz(20);
        for (const o of grid.childNodes) o.classList.toggle('chosen', o === b);
        chosen = p.guid;
        accept.disabled = false;
        game.actions.frChoose(p.guid, false, sabotage);
      });
      grid.appendChild(b);
    }
    const what = sabotage !== NO_SABOTAGE
      ? h('p', { class: 'fr-hint', testid: 'fr-sabotage', text: ft(ctx, 'sabotage') + ': ' + boostName(sabotage) })
      : null;
    // the app shows what is thrown: its picture over its name
    const thrown = sabotage !== NO_SABOTAGE ? boostPicture(sabotage, 'fr-boost fr-thrown') : null;
    return [say(gift ? 'chooseGift' : 'choose', 'small fr-marker'), grid, thrown, what, accept];
  }

  // A game's title as the app words it, when the build took the app's
  // texts; otherwise the level's short name.
  const titleOf = (level) => art.texts.titles[level] || level || '';

  const myAnimal = (d) => {
    const me = (d.players || []).find((p) => p.me || p.guid === d.me);
    return me && Number.isInteger(me.avatarId) && ANIMALS[me.avatarId] ? me.avatarId : -1;
  };

  function showPicking(on) {
    picking = on;
    key = null;
    update(view);
  }

  // Lobby: the console finds the player an animal after the selfie, and most
  // keep it. Another one can be had behind a small button, as in the app.
  function animalFound(d) {
    const pic = h('i', { class: 'fr-found-pic' });
    const name = h('p', { class: 'fr-say huge', testid: 'fr-found' });
    let shown = null;
    refresh = (now) => {
      const id = myAnimal(now);
      if (id === shown) return;
      if (shown !== null) restart(pic, 'fr-pulse');
      shown = id;
      const url = id < 0 ? null : art.image('animal', ANIMALS[id]);
      pic.style.backgroundImage = url ? 'url("' + url + '")' : '';
      pic.hidden = !url;
      name.textContent = id < 0 ? '...' : ft(ctx, 'animal_' + ANIMALS[id]);
    };
    refresh(d);
    return [say('animalTitle', 'small'), pic, name,
      wide('animalDone', () => game.actions.frProfileDone(), 'fr-animal-done', 'accent'),
      link('animalChange', () => showPicking(true), 'fr-animal-change')];
  }

  // A small button for what few players need.
  const link = (k, onClick, testid) => h('button', { class: 'fr-link', type: 'button', testid, text: ft(ctx, k), on: { click: onClick } });

  // The grid behind it: the player's own animal, and the others still free.
  // Each pick comes back from the console as a new record and a new list of
  // taken animals; that only moves the marks, the cards stay.
  function animalChoice(d) {
    let mine = -1;
    const grid = h('div', { class: 'fr-animals' });
    const cards = ANIMALS.map((name, id) => {
      const b = h('button', { class: 'fr-animal', type: 'button', testid: 'fr-animal-' + id });
      const pic = h('i', { class: 'fr-animal-pic' });
      if (paint(pic, 'animal', name)) {
        b.appendChild(pic);
        b.classList.add('pictured');
      }
      b.appendChild(h('span', { text: ft(ctx, 'animal_' + name) }));
      b.addEventListener('click', () => {
        buzz(15);
        if (id !== mine) game.actions.frAnimal(id);
        showPicking(false);
      });
      grid.appendChild(b);
      return b;
    });
    refresh = (now) => {
      const s = now.state || {};
      mine = myAnimal(now);
      const taken = s.ClaimedAvatars ? Array.from(s.ClaimedAvatars) : [];
      cards.forEach((b, id) => {
        b.classList.toggle('chosen', id === mine);
        b.disabled = id !== mine && taken.includes(id);
      });
    };
    refresh(d);
    return [say('animalPick', 'small'), grid, hint('animalHelp'), link('animalBack', () => showPicking(false), 'fr-animal-back')];
  }

  // Lobby: the picture to shake by, which also takes taps.
  function shakeButton(d) {
    startShake(); // works at once where no permission is asked
    const b = bigButton('customize', {
      level: d.level,
      onTap: () => {
        startShake();
        game.actions.frCustomize();
        pulse();
      },
      testid: 'fr-customize',
    });
    pulseTarget = b;
    root.classList.add('shaking');
    return b;
  }

  // Screens without the tilt ring that still need the phone's motion, which
  // iOS gives only after a tap. The button goes once there is motion.
  function motionButton(label, onMotionOn = () => {}) {
    const allow = () => startTilt().then((ok) => {
      if (!ok) return;
      onMotionOn();
      b.hidden = true;
    });
    const b = wide(label, allow, 'fr-motion-start', 'accent');
    b.hidden = tiltOn;
    allow(); // no tap needed on Android, or when the player has said yes before
    return b;
  }

  // A line of two parts: a label and a value in large type.
  const fact = (k, value, testid) => h('p', { class: 'fr-fact' }, h('span', { text: ft(ctx, k) }),
    h('b', { testid, text: String(value) }));

  // Auction, Final: pick one of the lots on the TV's stands, set how many
  // coins to offer, and bid.
  function auction(s) {
    const lots = s.Boosts ? Array.from(s.Boosts) : [];
    const max = bidLimit(s);
    if (!lots.length) return [picture('tv', 'fr-tv'), say('bidNone', 'small')];
    let stand = -1;
    let sent = false;
    const row = h('div', { class: 'fr-lots' });
    const amount = h('b', { class: 'fr-bid-n', testid: 'fr-bid-value', text: '0' });
    const slider = h('input', { class: 'fr-slider', testid: 'fr-bid-slider', attrs: { type: 'range', min: '0', max: String(max), step: '1' } });
    slider.value = '0';
    const value = () => Math.max(0, Math.min(max, Math.round(Number(slider.value) || 0)));
    const bid = wide('bid', () => {
      if (stand < 0 || sent) return;
      sent = true;
      bid.disabled = true;
      slider.disabled = true;
      row.classList.add('done');
      game.actions.frBid(value(), stand);
      note.textContent = ft(ctx, 'bidPlaced');
    }, 'fr-bid', 'accent');
    bid.disabled = true;
    const note = say('auctionPick', 'small');
    // what the chosen lot is and does, in the app's words
    const about = h('div', { class: 'fr-lot-about', testid: 'fr-lot-about' });
    slider.addEventListener('input', () => { amount.textContent = String(value()); });
    lots.forEach((_boost, i) => {
      const b = h('button', { class: 'fr-lot', type: 'button', testid: 'fr-lot-' + i });
      const pic = boostPicture(_boost, 'fr-lot-pic');
      const name = art.texts.boosts[_boost];
      // the lot itself, as on the TV's stands; without the art, its number
      if (pic) b.appendChild(pic);
      else b.append(h('span', { text: ft(ctx, 'lot') }), h('b', { text: String(i + 1) }));
      if (name) b.appendChild(h('span', { class: 'fr-lot-name', text: name }));
      if (pic) b.classList.add('pictured');
      b.addEventListener('click', () => {
        if (sent) return;
        buzz(15);
        stand = i;
        for (const o of row.childNodes) o.classList.toggle('chosen', o === b);
        bid.disabled = false;
        about.textContent = '';
        if (name) about.appendChild(h('b', { text: name }));
        if (art.texts.boostNotes[_boost]) about.appendChild(h('span', { text: art.texts.boostNotes[_boost] }));
      });
      row.appendChild(b);
    });
    const coin = h('i', { class: 'fr-count-pic' });
    paint(coin, 'coin');
    return [note, row, about, h('div', { class: 'fr-bid-amount fr-coins' }, coin, amount), slider, bid];
  }

  // The bid as the console holds it, while it is settled and after.
  function bidResult(s, k, cls) {
    const parts = [say(k, cls)];
    const lot = s.Boosts && Number.isInteger(s.SelectedStand) ? Array.from(s.Boosts)[s.SelectedStand] : undefined;
    const pic = lot === undefined ? null : boostPicture(lot, 'fr-boost big');
    if (pic) {
      // as the app: the lot, "you bid on the:", its name
      const name = art.texts.boosts[lot];
      parts.push(pic, name && art.texts.ui.bidOn ? h('p', { class: 'fr-hint', text: art.texts.ui.bidOn }) : null,
        name ? h('p', { class: 'fr-hint fr-lot-won', text: name }) : null);
    }
    else if (Number.isInteger(s.SelectedStand) && s.SelectedStand >= 0) parts.push(fact('lot', s.SelectedStand + 1, 'fr-bid-lot'));
    if (Number.isInteger(s.Bid)) parts.push(fact('bidYours', s.Bid, 'fr-bid-own'));
    return parts;
  }

  // Trappy: tap a free field of the grid, then confirm.
  function trapPlacement(s) {
    const grid = trapGrid(s);
    if (!grid.w || !grid.h) return [picture('tv', 'fr-tv'), say('lookAtTv')];
    const type = s.TrapToPlace || 0;
    const board = h('div', { class: 'fr-grid', testid: 'fr-grid' });
    board.style.setProperty('--fr-grid-w', String(grid.w));
    board.style.setProperty('--fr-grid-h', String(grid.h));
    let chosen = null;
    let sent = false;
    const confirm = wide('trapConfirm', () => {
      if (!chosen || sent) return;
      sent = true;
      confirm.disabled = true;
      board.classList.add('done');
      game.actions.frTrap(chosen.x, chosen.y, type);
    }, 'fr-trap-confirm', 'accent');
    confirm.disabled = true;
    // the top row of the screen is the far end of the field
    for (let y = grid.h - 1; y >= 0; y--) {
      for (let x = 0; x < grid.w; x++) {
        const what = grid.at(x, y);
        const free = trapAllowed(grid, x, y);
        const cell = h('button', {
          class: 'fr-cell' + (what ? ' ' + what : '') + (free ? '' : ' off'), type: 'button', testid: `fr-cell-${x}-${y}`,
        });
        cell.disabled = !free;
        cell.addEventListener('click', () => {
          if (sent || !free) return;
          buzz(15);
          chosen = { x, y };
          for (const o of board.childNodes) o.classList.toggle('chosen', o === cell);
          confirm.disabled = false;
        });
        board.appendChild(cell);
      }
    }
    // The app draws the field itself; a field of its size is laid over the
    // drawing, each cell on its stone.
    let shown = board;
    const map = art.image('trapMap');
    if (map && grid.w === TRAP_MAP.w && grid.h === TRAP_MAP.h) {
      shown = h('div', { class: 'fr-grid-map', testid: 'fr-grid-map' }, board);
      slotBackground(shown, map);
      board.classList.add('pictured');
      for (const side of ['left', 'top', 'width', 'height']) board.style[side] = (TRAP_MAP[side] * 100).toFixed(2) + '%';
    }
    return [say(type === 1 ? 'trapSpring' : 'trapPlace', 'small'),
      Number.isInteger(s.TrapCount) ? fact('trapsLeft', s.TrapCount, 'fr-traps-left') : null,
      h('div', { class: 'fr-grid-fit' }, shown), confirm];
  }

  // Secret: the fox who is talking, and the message he sends. Our own look
  // draws a handset and an envelope in their place.
  const foxFace = () => {
    const p = h('div', { class: 'fr-fox' });
    paint(p, 'fox');
    return p;
  };
  // The app's layout of his message: who it is from, over a small fox with
  // the message mark.
  const foxNote = () => {
    const mark = h('i', { class: 'fr-fox-mark' });
    paint(mark, 'message');
    const face = h('div', { class: 'fr-fox small' }, mark);
    paint(face, 'fox');
    return h('div', { class: 'fr-fox-note' }, h('p', { class: 'fr-say small', text: ft(ctx, 'foxSecret') }), face);
  };
  // How long the call has run, as the app shows it: 00:07.
  function callClock() {
    const out = h('p', { class: 'fr-say small fr-call-clock', text: '00:00' });
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      out.textContent = String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
    }, 1000);
    cleanup.push(() => clearInterval(t));
    return out;
  }
  const letter = () => {
    const p = h('div', { class: 'fr-letter' });
    paint(p, 'message');
    return p;
  };

  // Walk: the fox's tip after a game. The console sends only its key and whom
  // it is about; the words are the app's. Without them, who it is about.
  function tip(d) {
    const s = d.state || {};
    const text = art.texts.tips[s.TacticalGameKey];
    const about = (d.players || []).find((p) => p.guid === s.OtherPlayerGuid);
    const out = [picture('fox', 'fr-tv'), text ? h('p', { class: 'fr-say small', testid: 'fr-tip', text }) : say('tactical', 'small')];
    if (about && !/_YOU$/.test(s.TacticalGameKey || '')) {
      const name = h('p', { class: 'fr-say small', testid: 'fr-tip-player', text: about.name || '?' });
      const colour = art.playerColor(about.colorId);
      if (colour) name.style.color = colour;
      out.push(h('div', { class: 'fr-tip-player' },
        about.photoUrl ? h('img', { attrs: { src: about.photoUrl, alt: '' } }) : null, name));
    }
    return out;
  }

  // Secret: what the fox asks for, from the mission's kind.
  function mission(d) {
    const s = d.state || {};
    const kind = Number.isInteger(s.MissionType) && s.MissionType >= 0 && s.MissionType <= 4 ? s.MissionType : 4;
    const target = (d.players || []).find((p) => p.guid === s.TargetPlayerGuid);
    const who = (target && target.name) || ft(ctx, 'somebody');
    // the app's own wording when the build took it: a mission by kind, or
    // (kind 4) the one the next game has of its own
    const level = Object.keys(art.texts.gameMissions).find((l) => l.toLowerCase() === String(s.NextGameName || '').toLowerCase());
    const theirs = kind === 4 ? art.texts.gameMissions[level] : art.texts.missions[kind];
    const text = theirs ? theirs.replace('{0}', who) : ft(ctx, 'mission' + kind).replace('{name}', who);
    return [h('p', { class: 'fr-say small fr-mission', testid: 'fr-mission', text }),
      s.NextGameName ? h('p', { class: 'fr-hint', text: ft(ctx, 'missionNext') + ': ' + titleOf(s.NextGameName) }) : null];
  }

  // Walk: the games a player may pick next. A game with a practice round
  // can be started as one.
  function gameList(s) {
    const ids = s.EnabledGamesIds ? Array.from(s.EnabledGamesIds) : [];
    if (!ids.length) return [picture('tv', 'fr-tv'), say('gameNone', 'small')];
    const list = h('div', { class: 'fr-games' });
    let sent = false;
    const pick = (id, mode) => {
      if (sent) return;
      sent = true;
      buzz(20);
      list.classList.add('done');
      game.actions.frPickGame(id, mode);
    };
    for (const id of ids) {
      const play = h('button', { class: 'fr-game', type: 'button', testid: 'fr-game-' + id, text: titleOf(LEVELS[id]) || '#' + id });
      play.addEventListener('click', () => pick(id, MODE.normal));
      const practice = h('button', { class: 'fr-game-practice', type: 'button', testid: 'fr-game-practice-' + id, text: ft(ctx, 'gamePractice') });
      practice.addEventListener('click', () => pick(id, MODE.tutorial));
      const row = h('div', { class: 'fr-game-row' }, play);
      if (!NO_PRACTICE.includes(LEVELS[id])) row.appendChild(practice);
      list.appendChild(row);
    }
    return [say('gamePick', 'small'), list];
  }

  // ---------------------------------------------------------------- screens

  function controls(v) {
    const d = (v && v.data) || {};
    const s = d.state || {};
    const ui = (v && v.variant) || '';
    const parts = [];
    level = d.level || '';
    root.dataset.ui = ui;
    root.classList.remove('shaking');
    pulseTarget = null;
    if (helpOpen) {
      // the level's how-to-play, over whatever the console shows meanwhile
      return [say('howToPlay', 'small'), ...aboutLevel(d.level),
        wide('ready', () => help.click(), 'fr-help-close', 'accent')].filter(Boolean);
    }
    switch (ui) {
      case 'CHOOSE_ANIMAL': parts.push(...(picking ? animalChoice(d) : animalFound(d))); break;
      case 'CUSTOMIZE_AVATAR': {
        // iOS offers "Undo Typing" on a shake while the name field keeps focus
        if (globalThis.document && document.activeElement && document.activeElement.blur) document.activeElement.blur();
        shaped = false;
        parts.push(say('customizeTitle'), shakeButton(d), hint('customizeHelp'), motionButton('motionStart', startShake));
        break;
      }
      case 'FINISHED':
        // Out of the box, more shakes change the avatar's shape on the TV
        // until the player is happy with it, as in the app.
        if (!shaped) {
          parts.push(say('shapeTitle'), shakeButton(d), hint('shapeHelp'), motionButton('motionStart', startShake),
            wide('animalDone', () => {
              shaped = true;
              key = null;
              update(view);
            }, 'fr-shape-done', 'accent'));
          break;
        }
        parts.push(say('everybodyHelp', 'small'), wide('everybodyReady', () => game.actions.frEverybodyReady(), 'fr-everybody', 'accent'));
        break;
      case 'ACTION_BUTTON':
        parts.push(bigButton('press', {
          hold: true, enabled: s.ActionButtonInteractable !== false, level: d.level,
          fill: s.UseProgressButton ? s.ProgressButtonDuration || 0 : 0, // Hot: hold it until it is full
        }));
        break;
      case 'ACTION_SWIPE':
        parts.push(swipePad());
        break;
      case 'ACTION_LAUNCHER':
        parts.push(launcher(s.ActionLauncherInteractable !== false));
        break;
      case 'MINE_PLACEMENT':
        parts.push(...minePlacement(d.level, mapKey(s)));
        break;
      case 'MOVEMENT':
        parts.push(tiltPanel());
        if (s.ActionButtonInteractable) parts.push(bigButton('press', { hold: true, level: d.level }));
        break;
      // Chu: steer the fall and hold the button for the parachute
      case 'BUTTON_STATE':
        parts.push(tiltPanel(), bigButton('press', {
          hold: true, enabled: s.ActionButtonInteractable !== false, level: d.level, fill: Math.max(0, (s.PullDuration || 0) - 0.1),
        }));
        break;
      case 'CALIBRATE':
        parts.push(...calibrate());
        break;
      case 'PLAYER_CHOICE':
        parts.push(...playerChoice(d));
        break;
      case 'SKIP_BUTTON':
        parts.push(picture('tv', 'fr-tv'), say('lookAtTv', 'small'), wide('skip', () => game.actions.frSkip(), 'fr-skip'));
        break;
      case 'GENERIC_TIMER':
        parts.push(s.GenericTimerEnabled !== false ? timer(s.GenericTimerCooldown) : null, say('timer', 'small'));
        break;
      case 'SABOTAGE_TIMER':
        // the phone counts the wait down and tells the console when it is over
        parts.push(timer(s.SabotageCooldown || s.GenericTimerCooldown, () => game.actions.frSabotageReady()),
          say('sabotageWait', 'small'));
        break;
      // ---- Auction, Final
      case 'AUCTION': parts.push(...auction(s)); break;
      case 'BID_ITEM': parts.push(...bidResult(s, 'bidPlaced', 'small')); break;
      case 'WIN': parts.push(confetti(), ...bidResult(s, 'bidWon', 'huge')); break;
      case 'LOSE': parts.push(...bidResult(s, 'bidLost', 'huge')); break;
      // ---- Trappy
      case 'PLACE_TRAPS': parts.push(...trapPlacement(s)); break;
      // ---- Hot
      case 'REACHED_FINISH': parts.push(picture('win', 'fr-win'), say('finished', 'huge')); break;
      // ---- Secret: the fox rings, talks, then sends a message
      case 'FOX_CALL':
      {
        // the fox's face rings; with the app's art it is his portrait and
        // the button carries the app's handset
        const ring = h('div', { class: 'fr-ring', testid: 'fr-fox' });
        paint(ring, 'fox');
        if (appLayout && art.image('phone') && art.image('roundBase')) {
          // the app: who calls across the top, the fox, a round answer button
          parts.push(say('foxCall'), ring, round('foxAnswer', 'phone', () => game.actions.frSecret('answer'), 'fr-fox-answer', 'accent'));
        } else {
          const answer = wide('foxAnswer', () => game.actions.frSecret('answer'), 'fr-fox-answer', 'accent');
          const handset = h('i', { class: 'fr-wide-pic' });
          if (paint(handset, 'phone')) answer.insertBefore(handset, answer.firstChild);
          parts.push(ring, say('foxCall'), answer);
        }
        buzz([200, 100, 200]);
        playSound(art.sound('ring'), { loop: true });
        break;
      }
      case 'FOX_TALK': {
        // The app plays the fox's voice and reports its start and end.
        // Here the mission is read instead, and "got it" ends the call.
        game.actions.frSecret('started');
        let heard = false;
        const hangUp = () => {
          if (heard) return;
          heard = true;
          done.disabled = true;
          game.actions.frSecret('heard');
        };
        const inApp = appLayout && art.image('hangUp') && art.image('roundBase');
        const done = inApp ? round('foxHangUp', 'hangUp', hangUp, 'fr-fox-heard') : wide('foxHeard', hangUp, 'fr-fox-heard', 'accent');
        // with the app's sounds the fox talks, and the call ends with his
        // line as in the app; the button ends it sooner
        const lines = art.voice(locale);
        if (lines.length) playSound(lines[Math.floor(Math.random() * lines.length)], { onEnd: hangUp });
        // the app: his name and the call's clock, the fox, a round button
        // that hangs up; the mission he speaks is also written under him
        if (inApp) parts.push(h('div', { class: 'fr-call-top' }, say('foxCaller'), callClock()), foxFace(), ...mission(d), done);
        else parts.push(foxFace(), say('foxTalk', 'small'), ...mission(d), done);
        break;
      }
      case 'WAIT_FOR_ACCEPT_MESSAGE':
        if (appLayout) parts.push(foxNote(), h('div', { class: 'fr-dots' }, h('i'), h('i'), h('i')));
        else parts.push(letter(), h('div', { class: 'fr-dots' }, h('i'), h('i'), h('i')), say('foxMessage'));
        playSound(art.sound('hangup'));
        break;
      case 'WAIT_FOR_READ_MESSAGE': {
        let read = false;
        const done = wide('foxRead', () => {
          if (read) return;
          read = true;
          done.disabled = true;
          game.actions.frSecret('read');
        }, 'fr-fox-read', 'accent');
        if (appLayout) parts.push(foxNote(), ...mission(d), done);
        else parts.push(letter(), say('foxMessage', 'small'), ...mission(d), done);
        playSound(art.sound('message'));
        break;
      }
      // ---- Walk
      case 'SHOW_GAMELIST': parts.push(...gameList(s)); break;
      case 'SHOW_TACTICAL':
        parts.push(...tip(d), wide(appLayout ? 'foxHeard' : 'ready', () => game.actions.frWalkReady(), 'fr-walk-ready', 'accent'));
        break;
      // ---- Prison
      case 'WON_2CROWNS': parts.push(confetti(), picture('win', 'fr-win'), say('prisonCrowns2', 'huge')); break;
      case 'WON_1CROWN': parts.push(confetti(), picture('win', 'fr-win'), say('prisonCrowns1', 'huge')); break;
      case 'WON_NOTHING': parts.push(picture('lose', 'fr-lose'), say('prisonNothing')); break;
      case 'DISABLE_GAME': parts.push(say('paused')); break;
      case 'WAIT_FOR_OTHER_PLAYERS': {
        const pic = picture('wait', 'fr-wait');
        parts.push(pic.classList.contains('fr-art') ? pic : null, h('div', { class: 'fr-dots' }, h('i'), h('i'), h('i')), say('waitOthers'));
        break;
      }
      case 'INTRO': {
        // with the app's texts: which game it is, how it is won and played
        const [title, ...rest] = aboutLevel(d.level);
        parts.push(title, say('intro', 'huge'), ...rest);
        break;
      }
      case 'WIN_ROUND': case 'WIN_GAME': parts.push(confetti(), picture('win', 'fr-win'), say('win', 'huge')); break;
      case 'LOSE_ROUND': case 'LOSE_GAME': parts.push(picture('lose', 'fr-lose'), say('lose', 'huge')); break;
      case 'DEAD': case 'DEAD_STATE':
        if (canSabotage(d)) parts.push(...playerChoice(d));
        else parts.push(picture('lose', 'fr-lose'), say('dead', 'huge'));
        break;
      case 'NOT_ENOUGH_COINS': parts.push(say('coins')); break;
      // Prison's and End's own TV scenes, and the app's reconnect screen
      // (this page reconnects by itself)
      case 'LOOK_AT_TV': case 'EMPTY': case '': case 'CUSTOM_STATE': case 'TITLE': case 'FOX_INTRO': case 'RECONNECT':
      case 'HIGHEST': case 'TUMBLING_STATE': case 'BOMB_STATE': case 'PULLED_STATE': case 'RESPAWN_STATE':
        parts.push(picture('tv', 'fr-tv'), say('lookAtTv'));
        break;
      default:
        parts.push(picture('tv', 'fr-tv'), say('lookAtTv'), h('p', { class: 'fr-debug', testid: 'fr-unknown', text: (d.level || '') + ' / ' + ui }));
    }
    if (ui === 'CHOOSE_ANIMAL') return parts.filter(Boolean); // not a state of the console: nothing else applies
    if (s.MustPressReady && ui !== 'FINISHED') parts.push(wide('ready', () => game.actions.frReady(), 'fr-ready', 'accent'));
    // Levels that steer by tilt want it whenever the console listens for it.
    // The ring is MOVEMENT's; beside another control there is no room for it.
    // The lobby listens too, but has nothing to steer.
    const tilt = wantsTilt(d.level, s);
    if (tilt && d.level === 'Cust') startTilt();
    else if (tilt && !RINGS.includes(ui)) parts.push(motionButton('tiltStart'));
    if (!tilt && !RINGS.includes(ui) && ui !== 'CUSTOMIZE_AVATAR') stopTilt();
    if (ui !== 'CUSTOMIZE_AVATAR' && (ui !== 'FINISHED' || shaped)) stopShake();
    return parts.filter(Boolean);
  }

  // A screen taller than the window (a browser with tall bars, a small phone)
  // is scaled down as a whole, so that no button is out of reach.
  function fit() {
    body.style.transform = '';
    body.style.height = '';
    body.style.flex = '';
    const room = body.clientHeight;
    const shown = Array.from(body.children).filter((c) => c.offsetHeight);
    if (!room || !shown.length) return;
    const css = getComputedStyle(body);
    const need = Math.max(...shown.map((c) => c.offsetTop + c.offsetHeight)) - Math.min(...shown.map((c) => c.offsetTop))
      + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
    if (need <= room + 1) return;
    const k = Math.max(0.4, room / need);
    body.style.flex = 'none';
    body.style.height = room / k + 'px';
    body.style.transform = `scale(${k})`;
  }
  const sizes = typeof globalThis.ResizeObserver === 'function' ? new globalThis.ResizeObserver(fit) : null;
  if (sizes) sizes.observe(root);

  function update(v) {
    view = v;
    const d = (v && v.data) || {};
    const s = d.state || {};
    // a count that changes bumps, as the app's does
    for (const [c, n] of [[crowns, s.CrownsCount || 0], [coins, s.CoinsCount || 0]]) {
      const text = String(n);
      if (c.n.textContent !== text) {
        if (c.n.textContent !== '') restart(c.box, 'fr-bump');
        c.n.textContent = text;
      }
    }
    bar.hidden = d.level === 'Cust';
    if (d.level !== helpLevel) {
      helpLevel = d.level;
      helpOpen = false;
      key = null;
      restart(help, 'fr-new'); // the app's "?" waves when a game starts
    }
    help.hidden = !(art.howToPlay(d.level).length || art.texts.howToWin[d.level]);
    // who plays: the animal the console gave this phone
    const me = (d.players || []).find((p) => p.me || p.guid === d.me);
    const animal = me && Number.isInteger(me.avatarId) ? art.image('animal', ANIMALS[me.avatarId]) : null;
    portrait.style.setProperty('--fr-animal', animal ? 'url("' + animal + '")' : 'none');
    portrait.classList.toggle('known', !!animal);
    // the controls take the player's own colour, as the app's do
    const colour = art.playerColor(me ? me.colorId : undefined);
    if (colour) root.style.setProperty('--fr-accent', colour);
    else root.style.removeProperty('--fr-accent');
    help.classList.toggle('open', helpOpen);
    root.classList.toggle('attract', !!s.ActionButtonDoAttract); // the console wants the button noticed
    const k = controlsKey(v && v.variant, s, d.players);
    if (k === key) {
      if (refresh) refresh(d);
      return;
    }
    key = k;
    refresh = null;
    for (const f of cleanup) f();
    cleanup = [];
    tiltDot = null;
    while (body.firstChild) {
      if (sizes) sizes.unobserve(body.firstChild);
      body.removeChild(body.firstChild);
    }
    body.append(...controls(v));
    if (sizes) {
      fit();
      for (const c of body.children) sizes.observe(c); // and again whenever one changes
    }
  }

  update(view);
  return {
    update,
    unmount() {
      if (sizes) sizes.disconnect();
      stopTilt();
      stopShake();
      for (const f of cleanup) f();
    },
  };
}
