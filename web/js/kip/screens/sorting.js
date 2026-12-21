// Sorting round, laid out like the original app: a big round bucket coming in
// from each side, the current answer on a token in the middle. The token is
// swiped to a side (or the bucket is tapped).

import { kt, shuffled } from '../ui.js';
import { localDelta, createClock, fitText, keepFitted } from '../effects.js';

export const SWIPE_PX = 60;
const NEXT_MS = 350;

export const demos = [{
  variant: '', data: {
    key: 1, question: 'Fruit or vegetable?', duration: 30,
    left: { id: 'L', label: 'Fruit' }, right: { id: 'R', label: 'Vegetable' },
    items: [{ id: 'a', text: 'Tomato', left: true }, { id: 'b', text: 'Carrot', left: false }, { id: 'c', text: 'Plum', left: true }],
  },
}];

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const root = h('div', { class: 'kip-sorting' });
  el.appendChild(root);
  let key = null;
  let cleanup = () => {};

  function build(d) {
    cleanup();
    while (root.firstChild) root.removeChild(root.firstChild);
    const queue = shuffled(d.items || []);
    let busy = false;
    let timer = null;
    const clock = createClock(h, d.duration);
    const counter = h('p', { class: 'kip-counter', attrs: { role: 'status' } });
    const text = h('span', { class: 'game-text kip-token-text' });
    const token = h('div', { class: 'kip-sort-token', testid: 'kip-sort-token' }, text);

    const show = () => {
      token.classList.remove('gone-left', 'gone-right');
      token.style.translate = '';
      if (!queue.length) {
        token.hidden = true;
        counter.textContent = kt(ctx, 'done');
        for (const b of buckets) b.disabled = true;
        game.actions.kipSortDone();
        return;
      }
      text.textContent = queue[0].text;
      fitText(text);
      counter.textContent = kt(ctx, 'toGo', queue.length);
    };
    const pick = (toLeft) => {
      if (busy || !queue.length) return;
      const item = queue.shift();
      const correct = item.left === toLeft;
      game.actions.kipSortAttempt(item.id, toLeft ? d.left.id : d.right.id, correct);
      const bucket = buckets[toLeft ? 0 : 1];
      bucket.classList.remove('good', 'bad');
      void bucket.offsetWidth;
      bucket.classList.add(correct ? 'good' : 'bad');
      token.style.translate = '';
      token.classList.add(toLeft ? 'gone-left' : 'gone-right');
      busy = true;
      timer = setTimeout(() => { busy = false; show(); }, NEXT_MS);
    };
    const bucket = (b, toLeft) => {
      const label = h('span', { class: 'game-text kip-bucket-label', text: (b && b.label) || '' });
      const btn = h('button', { class: ['kip-bucket', toLeft ? 'left' : 'right'], testid: toLeft ? 'kip-sort-left' : 'kip-sort-right', type: 'button' }, label);
      btn.addEventListener('click', () => pick(toLeft));
      return btn;
    };
    const buckets = [bucket(d.left, true), bucket(d.right, false)];

    let drag = null;
    token.addEventListener('pointerdown', (ev) => {
      if (busy) return;
      ev.preventDefault();
      try { token.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
      drag = { x: ev.clientX, y: ev.clientY, dx: 0 };
    });
    token.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      drag.dx = localDelta(ev.clientX - drag.x, ev.clientY - drag.y).x;
      token.style.translate = `${drag.dx.toFixed(0)}px 0`;
    });
    const drop = (ev) => {
      if (!drag) return;
      const dx = drag.dx;
      drag = null;
      if (ev.type !== 'pointercancel' && Math.abs(dx) >= SWIPE_PX) pick(dx < 0);
      else token.style.translate = '';
    };
    token.addEventListener('pointerup', drop);
    token.addEventListener('pointercancel', drop);

    root.append(...buckets,
      h('div', { class: 'kip-sort-arrows', attrs: { 'aria-hidden': 'true' } }), token,
      h('div', { class: 'kip-topbar slim' }, clock.el, h('h2', { class: 'kip-question game-text', text: d.question || '' })), counter);
    show();
    const unfit = keepFitted(root, () => { for (const b of buckets) fitText(b.firstChild); fitText(text); });
    cleanup = () => { clock.stop(); clearTimeout(timer); unfit(); };
  }

  function update(v) {
    const d = (v && v.data) || {};
    if (d.key !== key) { key = d.key; build(d); }
  }
  update(view);
  return { update, unmount() { cleanup(); } };
}
