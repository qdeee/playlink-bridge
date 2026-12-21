// The Frantics controller: one screen whose variant is the level state's
// UIState (see machine.js). It shows the control the console asks for:
// a button, a swipe pad, a launcher, tilt, a player choice, or a note to
// look at the TV. Plain look for now; the app's art is not used yet.

import { EN, pickTexts } from '../texts.js';

export const demos = [
  { variant: 'LOOK_AT_TV', data: { level: 'Jog', state: {}, players: [] } },
  { variant: 'ACTION_BUTTON', data: { level: 'Walk', state: { ActionButtonInteractable: true }, players: [] } },
  { variant: 'ACTION_SWIPE', data: { level: 'Jog', state: {}, players: [] } },
  { variant: 'MOVEMENT', data: { level: 'Bouncy', state: { GyroInputEnabled: true }, players: [] } },
  { variant: 'CUSTOMIZE_AVATAR', data: { level: 'Cust', state: {}, players: [] } },
  { variant: 'FINISHED', data: { level: 'Cust', state: {}, players: [] } },
  {
    variant: 'PLAYER_CHOICE',
    data: {
      level: 'Chu', state: {}, me: 'a',
      players: [{ guid: 'a', name: 'Me', me: true }, { guid: 'b', name: 'Alex' }, { guid: 'c', name: 'Sam' }],
    },
  },
];

const TILT_EVERY_MS = 33; // about as often as the app sends it

// Shake detection in the lobby, with the values of the app's lobby scene
// (CustScreenManager): a turn faster than 4 rad/s or a jolt of 4 m/s^2 beyond
// gravity counts as one shake, at most one every 0.25 s.
export const SHAKE = Object.freeze({ gyro: 4, accel: 4, minDelayMs: 250 });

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

function ft(ctx, key) {
  const locale = (ctx.i18n && ctx.i18n.locale) || (typeof navigator !== 'undefined' ? navigator.language : 'en');
  const t = pickTexts(locale);
  return t[key] !== undefined ? t[key] : EN[key] !== undefined ? EN[key] : key;
}

// Gravity across the screen, -1..1 on each axis, from a devicemotion event.
export function gravityOf(e, angle = 0) {
  const g = e && (e.accelerationIncludingGravity || null);
  if (!g || g.x == null || g.y == null) return null;
  const clamp = (v) => Math.max(-1, Math.min(1, v / 9.81));
  let x = clamp(g.x);
  let y = clamp(g.y);
  const a = ((Math.round(angle / 90) % 4) + 4) % 4; // screen rotation
  for (let i = 0; i < a; i++) [x, y] = [-y, x];
  return { x, y, upsideDown: (g.z || 0) > 4 };
}

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const box = h('div', { class: 'stack center fr-play' });
  el.appendChild(box);
  let tiltOn = false;
  let lastTilt = 0;
  let shakeOn = false;
  let lastShake = 0;
  let cleanup = [];

  function onMotion(e) {
    const now = Date.now();
    if (now - lastTilt < TILT_EVERY_MS) return;
    const angle = (globalThis.screen && screen.orientation && screen.orientation.angle) || 0;
    const g = gravityOf(e, angle);
    if (!g) return;
    lastTilt = now;
    game.actions.frTilt(g.x, g.y, g.upsideDown);
  }

  function onShake(e) {
    const now = Date.now();
    if (now - lastShake < SHAKE.minDelayMs || !isShake(e)) return;
    lastShake = now;
    game.actions.frCustomize();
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

  const note = (key) => h('p', { class: 'title fr-note', text: ft(ctx, key) });
  const big = (key, onClick, testid) => {
    const b = h('button', { class: 'fr-big-button', type: 'button', testid, text: ft(ctx, key) });
    b.addEventListener('click', onClick);
    return b;
  };

  function hold(key) {
    const b = h('button', { class: 'fr-big-button fr-hold', type: 'button', testid: 'fr-button', text: ft(ctx, key) });
    const down = (e) => { e.preventDefault(); b.classList.add('down'); game.actions.frButton(0, true); };
    const up = () => { if (b.classList.contains('down')) { b.classList.remove('down'); game.actions.frButton(0, false); } };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    return b;
  }

  // A pad that reports the drag from press to release, in CSS pixels.
  function pad(key, onRelease) {
    const p = h('div', { class: 'fr-pad', testid: 'fr-pad' }, h('span', { text: ft(ctx, key) }));
    let start = null;
    p.addEventListener('pointerdown', (e) => { start = { x: e.clientX, y: e.clientY }; p.setPointerCapture(e.pointerId); });
    p.addEventListener('pointerup', (e) => {
      if (!start) return;
      onRelease(e.clientX - start.x, start.y - e.clientY, p.getBoundingClientRect());
      start = null;
    });
    p.addEventListener('pointercancel', () => { start = null; });
    return p;
  }

  function tiltPanel() {
    const out = [note('tilt')];
    if (!tiltOn) {
      const b = big('tiltStart', async () => { if (await startTilt()) update(view); }, 'fr-tilt');
      out.push(b);
    }
    return out;
  }

  function update(v) {
    view = v;
    const d = (v && v.data) || {};
    const s = d.state || {};
    while (box.firstChild) box.removeChild(box.firstChild);
    for (const f of cleanup) f();
    cleanup = [];
    const ui = (v && v.variant) || '';
    const parts = [];
    switch (ui) {
      case 'CUSTOMIZE_AVATAR':
        // iOS offers "Undo Typing" on a shake while the name field keeps focus
        if (globalThis.document && document.activeElement && document.activeElement.blur) document.activeElement.blur();
        startShake(); // works at once where no permission is asked
        parts.push(h('p', { class: 'text', text: ft(ctx, 'customizeHelp') }), big('customize', () => {
          startShake();
          game.actions.frCustomize();
        }, 'fr-customize'));
        break;
      case 'FINISHED':
        parts.push(h('p', { class: 'text', text: ft(ctx, 'everybodyHelp') }), big('everybodyReady', () => game.actions.frEverybodyReady(), 'fr-everybody'));
        break;
      case 'ACTION_BUTTON':
        parts.push(hold('press'));
        break;
      case 'ACTION_SWIPE':
        parts.push(pad('swipe', (dx, dy) => game.actions.frSwipe(dx * devicePixelRatio, dy * devicePixelRatio)));
        break;
      case 'ACTION_LAUNCHER':
        parts.push(pad('launch', (dx, dy, r) => {
          const n = Math.max(r.width, r.height) || 1;
          game.actions.frLaunch(-dx / n, -dy / n, true);
        }));
        break;
      case 'MOVEMENT':
        parts.push(...tiltPanel());
        if (s.ActionButtonInteractable) parts.push(hold('press'));
        break;
      case 'CALIBRATE':
        parts.push(note('calibrate'), big('calibrateButton', () => { startTilt(); game.actions.frCalibrated(0); }, 'fr-calibrate'));
        break;
      case 'PLAYER_CHOICE': {
        parts.push(note('choose'));
        for (const p of (d.players || []).filter((x) => !x.me)) {
          const b = h('button', { class: 'fr-player', type: 'button', testid: 'fr-player-' + p.guid },
            p.photoUrl ? h('img', { attrs: { src: p.photoUrl, alt: '' } }) : null, h('span', { text: p.name || '?' }));
          b.addEventListener('click', () => game.actions.frSabotage(p.guid, 0));
          parts.push(b);
        }
        break;
      }
      case 'SKIP_BUTTON':
        parts.push(big('skip', () => game.actions.frSkip(), 'fr-skip'));
        break;
      case 'WAIT_FOR_OTHER_PLAYERS': parts.push(note('waitOthers')); break;
      case 'INTRO': parts.push(note('intro')); break;
      case 'WIN_ROUND': case 'WIN_GAME': parts.push(note('win')); break;
      case 'LOSE_ROUND': case 'LOSE_GAME': parts.push(note('lose')); break;
      case 'DEAD': parts.push(note('dead')); break;
      case 'GENERIC_TIMER': case 'SABOTAGE_TIMER': parts.push(note('timer')); break;
      case 'NOT_ENOUGH_COINS': parts.push(note('coins')); break;
      case 'LOOK_AT_TV': case 'EMPTY': case '': parts.push(note('lookAtTv')); break;
      default:
        parts.push(note('lookAtTv'), h('p', { class: 'fr-debug', text: (d.level || '') + ' / ' + ui }));
    }
    if (s.MustPressReady && ui !== 'FINISHED') parts.push(big('ready', () => game.actions.frReady(), 'fr-ready'));
    // Levels that steer by tilt want it whenever the console listens for it.
    if (s.GyroInputEnabled && ui !== 'MOVEMENT') parts.push(...tiltPanel());
    if (!s.GyroInputEnabled && ui !== 'MOVEMENT' && ui !== 'CALIBRATE') stopTilt();
    if (ui !== 'CUSTOMIZE_AVATAR') stopShake();
    box.append(...parts.filter(Boolean));
  }

  update(view);
  return {
    update,
    unmount() {
      stopTilt();
      stopShake();
      for (const f of cleanup) f();
    },
  };
}
