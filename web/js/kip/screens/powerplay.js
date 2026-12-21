// Power play choice, laid out like the original app.
//
// Stage one: a huge disc hangs in from the top of the screen with the three
// power play slots on it (star-shaped buttons, the middle one lower), each
// with its name on a band and a description underneath.
// Stage two, after a power is picked: the disc shrinks to a dome at the top
// with the picked power in it, and the players it can hit fan out below along
// the dome's edge, each in a wedge. Tapping a player sends the choice; tapping
// the dome goes back.
//
// All measures are the app's, on its 2048 x 1152 canvas with the origin in
// the middle of the screen and y upwards.

import { kt, powerName, powerHelp, POWER_ICON } from '../ui.js';
import { paintSprite } from '../art.js';

// PowerType -> the app's icon sprite
const ICON_SPRITE = { 1: 'Bet', 4: 'Freeze', 5: 'Bomb', 6: 'Conceal', 7: 'Paint', 8: 'Flashpoints', 10: 'PaintFreeze', 11: 'FreezeBomb', 12: 'PaintConceal' };

export const CANVAS_H = 1152;
// The disc: full size while a power is being picked, then scaled and moved.
export const DISC = { w: 4801, h: 3269, y: 1140, pickedScaleX: 0.25, pickedScaleY: 0.27, pickedY: 540 };
// Slot buttons (centre x, centre y, size) and the top of their descriptions.
export const SLOTS = [
  { x: -625, y: 99, descY: -226 },
  { x: 0, y: 12, descY: -313 },
  { x: 625, y: 99, descY: -226 },
];
export const SLOT_SIZE = 625;
export const TARGET_SIZE = 320;
// Per number of targets: degrees between neighbours, size factor, distance
// outside the dome's edge (the app's PowerPlaySelectTargetListView.visuals).
export const TARGET_VISUALS = [
  { angle: 55, scale: 1.45, offset: 270 },
  { angle: 52, scale: 1.5, offset: 300 },
  { angle: 44, scale: 1.45, offset: 270 },
  { angle: 40, scale: 1.4, offset: 280 },
  { angle: 32, scale: 1.2, offset: 270 },
  { angle: 27.5, scale: 1.1, offset: 280 },
];
const EXTRA_SEGMENTS = 4;

const rad = (deg) => (deg * Math.PI) / 180;
const cqh = (units) => `${((units / CANVAS_H) * 100).toFixed(2)}cqh`;
// canvas point -> css left/top of a box centred on it
const place = (el, x, y, w, h = w) => {
  el.style.left = `calc(50% + ${cqh(x - w / 2)})`;
  el.style.top = cqh(CANVAS_H / 2 - y - h / 2);
  el.style.width = cqh(w);
  el.style.height = cqh(h);
};

// Where the app puts `count` targets: centres on its canvas, their size, and
// the directions of the wedge edges between them (degrees from straight
// down, positive to the right).
export function targetLayout(count) {
  const n = Math.max(1, Math.min(count, TARGET_VISUALS.length));
  const v = TARGET_VISUALS[n - 1];
  const rx = (DISC.w * DISC.pickedScaleX) / 2 + v.offset;
  const ry = (DISC.h * DISC.pickedScaleY) / 2 + v.offset;
  const half = (n - 1) / 2;
  const spots = [];
  for (let i = 0; i < n; i++) {
    const a = rad((i - half) * v.angle);
    spots.push({ x: rx * Math.sin(a), y: DISC.pickedY - ry * Math.cos(a) });
  }
  const edges = [];
  for (let i = -EXTRA_SEGMENTS; i <= n + EXTRA_SEGMENTS; i++) {
    const a = (i - half - 0.5) * v.angle;
    if (Math.abs(a) >= 89) continue;
    edges.push((Math.atan(Math.tan(rad(a)) * (rx / ry)) * 180) / Math.PI);
  }
  return { spots, size: TARGET_SIZE * v.scale, edges };
}

// The wedges as a css conic gradient around the dome's centre.
export function wedgeGradient(edges) {
  const stops = [];
  const css = edges.map((e) => 180 - e).sort((a, b) => a - b); // css angles run clockwise from the top
  let from = 90;
  css.concat([270]).forEach((to, i) => {
    const c = i % 2 ? 'var(--kip-wedge-a)' : 'var(--kip-wedge-b)';
    stops.push(`${c} ${from.toFixed(2)}deg ${to.toFixed(2)}deg`);
    from = to;
  });
  return `conic-gradient(from 0deg, transparent 0deg 90deg, ${stops.join(', ')}, transparent 270deg 360deg)`;
}

const PLAYERS = [
  { slot: 0, name: 'Alex', imageGuid: '', self: true },
  { slot: 1, name: 'Sam', imageGuid: '', self: false },
  { slot: 2, name: 'Kim', imageGuid: '', self: false },
  { slot: 3, name: 'Robin', imageGuid: '', self: false },
];
const POWERS = [
  { slot: 0, type: 5, targets: [1, 2, 3], targetCount: 1, isNew: false },
  { slot: 1, type: 4, targets: [1, 2, 3], targetCount: 1, isNew: true },
  { slot: 2, type: 10, targets: [1, 2, 3], targetCount: 3, isNew: false },
];

export const demos = [
  { variant: '', data: { key: 1, powers: POWERS, players: PLAYERS, sent: false } },
  { variant: 'two', data: { key: 1, powers: POWERS.slice(0, 2).map((p) => ({ ...p, targets: [1, 2] })), players: PLAYERS, sent: false } },
  { variant: 'sent', data: { key: 1, powers: POWERS, players: PLAYERS, sent: true } },
];

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const art = ctx.assets && ctx.assets.kip;
  const root = h('div', { class: 'kip-wheel' });
  el.appendChild(root);
  let data = {};
  let key = null;
  let picked = null; // the power whose target is being chosen
  let sentTo = null; // target slots of the choice that went out

  function portrait(p) {
    const url = p.imageGuid && game.resources ? game.resources.url(p.imageGuid) : null;
    return url
      ? h('img', { class: 'kip-portrait', attrs: { src: url, alt: '', draggable: 'false' } })
      : h('span', { class: 'kip-portrait kip-portrait-empty', text: (p.name || '?').slice(0, 1).toUpperCase() });
  }

  function star(p) {
    const icon = h('span', { class: 'kip-star-icon', attrs: { 'aria-hidden': 'true' }, text: POWER_ICON[p.type] || '\u2605' });
    if (ICON_SPRITE[p.type] && paintSprite(icon, art, `PowerPlayIcon_${ICON_SPRITE[p.type]}`)) {
      icon.textContent = '';
      icon.classList.add('art');
    }
    return [icon, h('span', { class: 'kip-star-name', text: powerName(ctx, p.type) })];
  }

  function disc(isPicked) {
    const d = h('div', { class: 'kip-disc', attrs: { 'aria-hidden': 'true' } });
    const w = DISC.w * (isPicked ? DISC.pickedScaleX : 1);
    const hh = DISC.h * (isPicked ? DISC.pickedScaleY : 1);
    place(d, 0, isPicked ? DISC.pickedY : DISC.y, w, hh);
    return d;
  }

  function send(targets) {
    if (data.sent || sentTo) return;
    sentTo = targets;
    render();
    game.actions.kipPowerPlay(picked.slot, targets);
  }

  function renderSlots() {
    root.append(disc(false), h('h2', { class: 'kip-wheel-title', text: kt(ctx, 'powerTitle') }));
    SLOTS.forEach((s, i) => {
      const p = (data.powers || []).find((x) => x.slot === i);
      if (!p) {
        const empty = h('span', { class: 'kip-star empty', attrs: { 'aria-hidden': 'true' } });
        place(empty, s.x, s.y, SLOT_SIZE * 0.9);
        root.appendChild(empty);
        return;
      }
      const b = h('button', { class: ['kip-star', p.isNew ? 'is-new' : ''], testid: `kip-power-${p.slot}`, type: 'button' }, ...star(p),
        p.isNew ? h('span', { class: 'kip-star-new', text: kt(ctx, 'powerNew') }) : null);
      place(b, s.x, s.y, SLOT_SIZE);
      b.addEventListener('click', () => { if (!data.sent) { picked = p; render(); } });
      const desc = h('p', { class: 'kip-star-desc', text: powerHelp(ctx, p.type) });
      place(desc, s.x, s.descY - 66, 562, 132);
      root.append(b, desc);
    });
  }

  function renderTargets() {
    const everyone = picked.targetCount > 1;
    const slots = picked.targets || [];
    const layout = targetLayout(everyone ? 1 : slots.length);
    const wedges = h('div', { class: 'kip-wedges', attrs: { 'aria-hidden': 'true' } });
    wedges.style.background = wedgeGradient(layout.edges);
    wedges.style.setProperty('--kip-wheel-centre', cqh(CANVAS_H / 2 - DISC.pickedY));
    root.append(wedges, disc(true));

    const back = h('button', { class: 'kip-star picked', testid: 'kip-power-back', type: 'button' }, ...star(picked));
    place(back, 0, 330, 380);
    back.addEventListener('click', () => { if (!data.sent && !sentTo) { picked = null; render(); } });
    root.append(back, h('h2', { class: 'kip-wheel-hint', text: kt(ctx, everyone ? 'powerEveryone' : 'powerTarget') }));

    const find = (slot) => (data.players || []).find((x) => x.slot === slot) || { slot, name: `#${slot + 1}`, imageGuid: '' };
    const done = sentTo || (data.sent ? [] : null);
    if (everyone) {
      const size = layout.size * 0.8;
      const b = h('button', { class: ['kip-target', 'all', done ? 'chosen' : ''], testid: 'kip-target-all', type: 'button' },
        ...slots.map((slot) => portrait(find(slot))));
      place(b, layout.spots[0].x, layout.spots[0].y, size + (slots.length - 1) * size * 0.47, size);
      b.disabled = !!done;
      b.addEventListener('click', () => send(slots));
      root.appendChild(b);
      return;
    }
    slots.slice(0, layout.spots.length).forEach((slot, i) => {
      const p = find(slot);
      const chosen = done && done.includes(slot);
      const b = h('button', { class: ['kip-target', done ? (chosen ? 'chosen' : 'passed') : ''], testid: `kip-target-${slot}`, type: 'button' },
        portrait(p), h('span', { class: 'kip-target-name', text: p.name }));
      place(b, layout.spots[i].x, layout.spots[i].y, layout.size);
      b.disabled = !!done;
      b.addEventListener('click', () => send([slot]));
      root.appendChild(b);
    });
  }

  function render() {
    while (root.firstChild) root.removeChild(root.firstChild);
    root.classList.toggle('targeting', !!picked);
    if (picked) { renderTargets(); return; }
    if (data.sent) {
      root.append(disc(false), h('h2', { class: 'kip-wheel-title', text: kt(ctx, 'powerNone') }));
      return;
    }
    renderSlots();
  }

  const off = game.resources && game.resources.on ? game.resources.on('added', () => { if (picked && !data.sent) render(); }) : null;

  function update(v) {
    data = (v && v.data) || {};
    if (data.key !== key) { key = data.key; picked = null; sentTo = null; }
    render();
  }
  update(view);
  return { update, unmount() { if (typeof off === 'function') off(); } };
}
