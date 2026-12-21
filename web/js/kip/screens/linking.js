// Linking round, laid out like the original app: three tokens in a row on
// top, three below, a counter in the middle. A token is dragged onto its
// partner in the other row (or both are tapped in turn); a linked pair leaves
// and the next pair takes the free places.

import { kt, shuffled } from '../ui.js';
import { localDelta, createClock, fitText, keepFitted } from '../effects.js';

export const VISIBLE_PAIRS = 3;
export const WRONG_BLOCK_MS = 750; // the app's LINK_INCORRECT_BLOCK_TIME
export const RIGHT_BLOCK_MS = 500; // the app's LINK_CORRECT_BLOCK_TIME

const pair = (side, n, text) => ({ id: `LNK1_Answer${side}0${n}`, text, match: n });

export const demos = [{
  variant: '', data: {
    key: 1, question: 'Match the capital to its country', duration: 40,
    left: [pair('A', 1, 'Paris'), pair('A', 2, 'Rome'), pair('A', 3, 'Oslo'), pair('A', 4, 'Lima')],
    right: [pair('B', 3, 'Norway'), pair('B', 1, 'France'), pair('B', 4, 'Peru'), pair('B', 2, 'Italy')],
  },
}];

// Pairs in the order they come into play; an item without a partner is left out.
export function linkPairs(left, right) {
  const out = [];
  const used = new Set();
  for (const top of left || []) {
    const bottom = (right || []).find((r) => r.match === top.match && !used.has(r.id));
    if (bottom) { used.add(bottom.id); out.push({ top, bottom }); }
  }
  return out;
}

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const root = h('div', { class: 'kip-linking' });
  el.appendChild(root);
  let key = null;
  let cleanup = () => {};

  function build(d) {
    cleanup();
    while (root.firstChild) root.removeChild(root.firstChild);
    const waiting = linkPairs(d.left, d.right);
    const total = waiting.length;
    let done = 0;
    let blockedUntil = 0;
    let selected = null;
    const timers = new Set();
    const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
    const clock = createClock(h, d.duration);
    const counter = h('p', { class: 'kip-counter', attrs: { role: 'status' } });
    const spiral = h('div', { class: 'kip-spiral', attrs: { 'aria-hidden': 'true' } });
    const free = { top: [0, 1, 2], bottom: shuffled([0, 1, 2]) };
    const count = () => { counter.textContent = done >= total ? kt(ctx, 'done') : kt(ctx, 'toGo', total - done); };

    function attempt(a, b) {
      const top = a.row === 'top' ? a : b;
      const bottom = a.row === 'top' ? b : a;
      const correct = top.item.match === bottom.item.match;
      game.actions.kipLinkAttempt(top.item.id, bottom.item.id, correct);
      blockedUntil = Date.now() + (correct ? RIGHT_BLOCK_MS : WRONG_BLOCK_MS);
      spiral.classList.remove('good', 'bad');
      void spiral.offsetWidth;
      spiral.classList.add(correct ? 'good' : 'bad');
      if (!correct) {
        for (const t of [top, bottom]) {
          t.b.classList.remove('rejected');
          void t.b.offsetWidth;
          t.b.classList.add('rejected');
        }
        return;
      }
      done++;
      count();
      for (const t of [top, bottom]) { t.b.disabled = true; t.b.classList.add('matched'); }
      later(() => {
        for (const t of [top, bottom]) { t.b.remove(); free[t.row].push(t.slot); }
        if (done >= total) later(() => game.actions.kipLinkDone(), 300);
        else deal();
      }, RIGHT_BLOCK_MS);
    }

    function token(item, row, slot) {
      const label = h('span', { class: 'game-text kip-token-text', text: item.text });
      const b = h('button', {
        class: ['kip-token', row, `slot${slot}`], testid: `kip-link-${row === 'top' ? 'left' : 'right'}-${item.id}`, type: 'button',
      }, label);
      const t = { item, row, slot, b };
      let drag = null;
      b.addEventListener('pointerdown', (ev) => {
        if (Date.now() < blockedUntil || b.disabled) return;
        ev.preventDefault();
        try { b.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
        drag = { x: ev.clientX, y: ev.clientY, moved: false };
        b.classList.add('dragging');
      });
      b.addEventListener('pointermove', (ev) => {
        if (!drag) return;
        const dx = ev.clientX - drag.x;
        const dy = ev.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 8) drag.moved = true;
        const l = localDelta(dx, dy);
        b.style.translate = `${l.x.toFixed(0)}px ${l.y.toFixed(0)}px`;
      });
      const drop = (ev) => {
        if (!drag) return;
        const moved = drag.moved;
        drag = null;
        b.classList.remove('dragging');
        b.style.translate = '';
        if (ev.type === 'pointercancel') return;
        let other = null;
        if (moved) {
          b.style.pointerEvents = 'none';
          const under = globalThis.document.elementFromPoint(ev.clientX, ev.clientY);
          b.style.pointerEvents = '';
          const hit = under && under.closest ? under.closest('.kip-token') : null;
          other = hit ? tokens.find((x) => x.b === hit) : null;
        } else if (selected && selected !== t && selected.row !== row) {
          other = selected;
        } else {
          if (selected) selected.b.classList.remove('selected');
          selected = selected === t ? null : t;
          if (selected) b.classList.add('selected');
          return;
        }
        if (selected) { selected.b.classList.remove('selected'); selected = null; }
        if (other && other.row !== row && !other.b.disabled) attempt(t, other);
      };
      b.addEventListener('pointerup', drop);
      b.addEventListener('pointercancel', drop);
      return t;
    }

    let tokens = [];
    function deal() {
      tokens = tokens.filter((t) => t.b.isConnected);
      while (waiting.length && free.top.length && free.bottom.length) {
        const p = waiting.shift();
        for (const t of [token(p.top, 'top', free.top.shift()), token(p.bottom, 'bottom', free.bottom.shift())]) {
          tokens.push(t);
          root.appendChild(t.b);
          fitText(t.b.firstChild);
        }
      }
    }

    root.append(spiral, h('div', { class: 'kip-topbar slim' }, clock.el, h('h2', { class: 'kip-question game-text', text: d.question || '' })), counter);
    count();
    deal();
    if (total === 0) game.actions.kipLinkDone();
    const unfit = keepFitted(root, () => { for (const t of tokens) fitText(t.b.firstChild); });
    cleanup = () => { clock.stop(); unfit(); for (const id of timers) clearTimeout(id); timers.clear(); };
  }

  function update(v) {
    const d = (v && v.data) || {};
    if (d.key !== key) { key = d.key; build(d); }
  }
  update(view);
  return { update, unmount() { cleanup(); } };
}
