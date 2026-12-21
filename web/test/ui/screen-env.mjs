// What a screen module is mounted with in tests: texts from the given table,
// neutral assets, a game that records the actions it is asked for.
import { h } from '../../js/util/dom.js';
import { createIcon } from '../../js/ui/icons.js';
import { formatText } from '../../js/i18n/i18n.js';

export function screenEnv(EN) {
  const t = (k, ...a) => formatText(EN[k] ?? k, a);
  const i18n = { lang: 'en', locale: 'en-US', dir: 'ltr', t, has: (k) => k in EN, addFallback() {} };
  const neutral = { mode: 'neutral', url: () => null, sprite: () => null, applySprite: () => false, backdrop: () => null, logo: () => null, sound: () => null };
  const sound = { played: [], unlocked: false, unlock() { this.unlocked = true; }, play(e) { this.played.push(e); } };
  const log = { debug() {}, info() {}, warn() {}, error() {} };

  function fakeGame() {
    const calls = [];
    const listeners = {};
    return {
      calls,
      state: { profile: { name: 'Alex' }, connected: true },
      resources: {
        urls: {},
        url(g) { return this.urls[g] || null; },
        on(ev, fn) { listeners[ev] = fn; return () => { delete listeners[ev]; }; },
        fire(g) { listeners.added && listeners.added(g); },
      },
      actions: new Proxy({}, { get: (_, n) => (...a) => { calls.push([n, ...a]); return Promise.resolve(); } }),
    };
  }

  function ctxFor(document, extra = {}) {
    const el = document.createElement('section');
    document.body.appendChild(el);
    return { el, game: fakeGame(), media: null, i18n, assets: neutral, h, icon: (n) => createIcon(n), log, sound, overlay: { open() {}, close() {} }, ...extra };
  }

  return { t, i18n, neutral, sound, log, fakeGame, ctxFor };
}
