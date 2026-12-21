// Category vote, and the once-per-game "power pick" that overrules the vote.

import { kt } from '../ui.js';

const CHOICES = ['Life sciences', 'Personality', 'Music', 'World stories'].map((text, index) => ({
  index, text, colour: 'rgb(255, 200, 120)', door: [5, 3, 7, 9][index],
}));

export const demos = [
  { variant: 'choose', data: { key: 1, header: '', choices: CHOICES, selected: null } },
  { variant: 'choose-voted', data: { key: 1, header: '', choices: CHOICES, selected: 2 } },
  { variant: 'override', data: { key: 2, category: 'Music', door: 7, pressed: false } },
];

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const box = h('div', { class: 'stack kip-category' });
  el.appendChild(box);

  // The app's door, coloured like the category (the pictures are grey).
  function doorPicture(index) {
    const url = ctx.assets && ctx.assets.kip ? ctx.assets.kip.door(index) : null;
    if (!url) return null;
    const tint = h('span', { class: 'kip-door-tint' });
    tint.style.setProperty('--door-image', `url("${url}")`);
    return h('span', { class: 'kip-door-art', attrs: { 'aria-hidden': 'true' } },
      tint, h('img', { attrs: { src: url, alt: '', draggable: 'false' } }));
  }

  function update(v) {
    const d = (v && v.data) || {};
    while (box.firstChild) box.removeChild(box.firstChild);
    if (String(v && v.variant).startsWith('override')) {
      const b = h('button', { class: 'kip-big-button', testid: 'kip-override', type: 'button', text: kt(ctx, 'overrideButton') });
      b.disabled = !!d.pressed;
      b.addEventListener('click', () => game.actions.kipOverride());
      box.append(
        h('h2', { class: 'title', text: kt(ctx, 'overrideTitle') }),
        doorPicture(d.door),
        h('p', { class: 'kip-category-name game-text', text: d.category || '' }),
        h('p', { class: 'text', text: d.pressed ? kt(ctx, 'overrideSent') : kt(ctx, 'overrideHelp') }),
        b,
      );
      return;
    }
    const voted = d.selected !== null && d.selected !== undefined;
    box.appendChild(h('h2', { class: 'title game-text', text: d.header || kt(ctx, 'categoryTitle') }));
    const doors = h('div', { class: 'kip-doors' });
    for (const c of d.choices || []) {
      const b = h('button', {
        class: ['kip-door', c.index === d.selected ? 'selected' : ''], testid: `kip-category-${c.index}`, type: 'button',
      }, doorPicture(c.door), h('span', { class: 'game-text kip-door-label', text: c.text }));
      if (c.colour) b.style.setProperty('--door', c.colour);
      b.disabled = voted;
      b.addEventListener('click', () => game.actions.kipChooseCategory(c.index));
      doors.appendChild(b);
    }
    box.appendChild(doors);
    if (voted) box.appendChild(h('p', { class: 'text', text: kt(ctx, 'categoryWait') }));
  }
  update(view);
  return { update, unmount() {} };
}
