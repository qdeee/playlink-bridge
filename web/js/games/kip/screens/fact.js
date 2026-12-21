// End-of-game fact: a scroll that the player taps open to read one of the
// app's facts (the console names it by number). Without the app's texts the
// fact is only on the TV.

import { kt } from '../ui.js';

export const demos = [{ variant: '', data: { number: 12 } }];

// The fact for a number, or '' when the app's texts are not there.
export function factText(ctx, number) {
  const art = ctx.assets && ctx.assets.kip;
  const keys = art && Array.isArray(art.facts) ? art.facts : [];
  if (!keys.length || !ctx.i18n || !ctx.i18n.hasAppText) return '';
  const key = keys[Math.abs(Math.trunc(Number(number)) || 0) % keys.length];
  const text = ctx.i18n.t(key);
  return typeof text === 'string' && text !== key ? text.trim() : '';
}

export function mount(ctx, view) {
  const { h, el } = ctx;
  const title = h('h2', { class: 'title', text: kt(ctx, 'factTitle') });
  const body = h('p', { class: 'kip-fact-text game-text' });
  const scroll = h('button', { class: 'kip-scroll', testid: 'kip-fact-scroll', type: 'button' }, body);
  const hint = h('p', { class: 'kip-note' });
  el.appendChild(h('div', { class: 'stack center kip-fact' }, title, scroll, hint));
  let text = '';
  let open = false;

  function render() {
    scroll.classList.toggle('open', open);
    body.textContent = open ? text : '';
    scroll.hidden = !text;
    hint.textContent = !text ? kt(ctx, 'factBody') : open ? '' : kt(ctx, 'factClosed');
  }
  scroll.addEventListener('click', () => { if (!open) { open = true; render(); } });

  function update(v) {
    text = factText(ctx, v && v.data ? v.data.number : 0);
    open = false;
    render();
  }
  update(view);
  return { update, unmount() {} };
}
