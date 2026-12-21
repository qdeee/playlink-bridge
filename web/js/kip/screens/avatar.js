// Character choice: the console says which avatars are free and confirms a pick.

import { kt, avatarFace, avatarLabel } from '../ui.js';
import { AVATAR_IDS } from '../messages.js';

export const demos = [
  { variant: '', data: { avatars: AVATAR_IDS.map((id, i) => ({ id, available: i !== 2 })), selected: '', pending: '' } },
  { variant: 'picked', data: { avatars: AVATAR_IDS.map((id, i) => ({ id, available: i !== 2 })), selected: 'MOUNTAINEER', pending: '' } },
];

export function mount(ctx, view) {
  const { h, el, game } = ctx;
  const grid = h('div', { class: 'kip-avatar-grid' });
  const next = h('button', { class: 'btn btn-primary', testid: 'kip-avatar-next', type: 'button', text: kt(ctx, 'next') });
  next.addEventListener('click', () => game.actions.kipAvatarNext());
  el.appendChild(h('div', { class: 'stack kip-avatar' }, h('h2', { class: 'title', text: kt(ctx, 'avatarTitle') }), grid, next));

  function update(v) {
    const d = (v && v.data) || {};
    while (grid.firstChild) grid.removeChild(grid.firstChild);
    for (const a of d.avatars || []) {
      const taken = !a.available && a.id !== d.selected;
      const b = h('button', {
        class: ['kip-avatar-choice', a.id === d.selected ? 'selected' : '', a.id === d.pending ? 'pending' : '', taken ? 'taken' : ''],
        testid: `kip-avatar-${a.id}`, type: 'button', attrs: { 'aria-pressed': a.id === d.selected ? 'true' : 'false', 'aria-label': avatarLabel(a.id) },
      }, avatarFace(ctx, a.id), taken ? h('span', { class: 'kip-avatar-taken', text: kt(ctx, 'avatarTaken') }) : null);
      b.disabled = taken || !!d.pending;
      b.addEventListener('click', () => game.actions.kipPickAvatar(a.id));
      grid.appendChild(b);
    }
    next.disabled = !d.selected || !!d.pending;
  }
  update(view);
  return { update, unmount() {} };
}
