// Guesstimate round, laid out like the original app: a slider along the
// bottom with the value in a bubble over its thumb, the ends of the scale at
// its sides and a round confirm button in the corner.

import { kt } from '../ui.js';
import { localPoint, createClock } from '../effects.js';

export const demos = [{
  variant: '', data: { key: 1, question: 'How tall is the Eiffel Tower?', duration: 20, min: 0, max: 500, step: 10, unit: 'm', value: 250, sent: false },
}];

// Value on the scale closest to v.
export function snap(v, min, max, step) {
  const s = step > 0 ? step : 1;
  const n = min + Math.round((v - min) / s) * s;
  return Math.min(max, Math.max(min, Number(n.toFixed(6))));
}

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const root = h('div', { class: 'kip-guess' });
  el.appendChild(root);
  let key = null;
  let sent = false;
  let cleanup = () => {};
  let confirm = null;

  function build(d) {
    cleanup();
    while (root.firstChild) root.removeChild(root.firstChild);
    const span = d.max - d.min || 1;
    let value = snap(d.value, d.min, d.max, d.step);
    const clock = createClock(h, d.duration);
    const digits = h('span', { class: 'kip-guess-value', attrs: { role: 'status' } });
    const unit = h('span', { class: 'kip-guess-unit', text: d.unit || '' });
    unit.hidden = !d.unit;
    const thumb = h('div', { class: 'kip-guess-thumb' }, h('div', { class: 'kip-guess-bubble' }, digits, unit));
    const track = h('div', { class: 'kip-guess-track', testid: 'kip-guess-range' }, h('div', { class: 'kip-guess-line' }), thumb);
    const set = (v) => {
      value = snap(v, d.min, d.max, d.step);
      thumb.style.left = `${(((value - d.min) / span) * 100).toFixed(2)}%`;
      digits.textContent = value.toLocaleString();
      game.actions.kipGuess(value);
    };
    let down = false;
    const move = (ev) => {
      if (sent) return;
      const p = localPoint(ev, track);
      set(d.min + (p.x / Math.max(1, track.offsetWidth)) * span);
    };
    track.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      try { track.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
      down = true;
      move(ev);
    });
    track.addEventListener('pointermove', (ev) => { if (down) move(ev); });
    const up = () => { down = false; };
    track.addEventListener('pointerup', up);
    track.addEventListener('pointercancel', up);
    const nudge = (dir) => {
      const b = h('button', { class: ['kip-guess-end', dir < 0 ? 'min' : 'max'], testid: dir < 0 ? 'kip-guess-less' : 'kip-guess-more', type: 'button' },
        h('span', { text: (dir < 0 ? d.min : d.max).toLocaleString() }));
      b.addEventListener('click', () => { if (!sent) set(value + dir * (d.step > 0 ? d.step : 1)); });
      return b;
    };
    confirm = h('button', { class: 'kip-guess-confirm', testid: 'kip-guess-confirm', type: 'button', attrs: { 'aria-label': kt(ctx, 'guessConfirm') }, text: '\u2713' });
    confirm.addEventListener('click', () => game.actions.kipGuessConfirm(value));
    root.append(h('div', { class: 'kip-topbar slim' }, clock.el, h('h2', { class: 'kip-question game-text', text: d.question || '' })),
      nudge(-1), track, nudge(1), confirm);
    set(value);
    cleanup = () => clock.stop();
  }

  function update(v) {
    const d = (v && v.data) || {};
    if (d.key !== key) { key = d.key; build(d); }
    sent = !!d.sent;
    root.classList.toggle('sent', sent);
    if (confirm) confirm.disabled = sent;
  }
  update(view);
  return { update, unmount() { cleanup(); } };
}
