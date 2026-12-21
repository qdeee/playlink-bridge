// Camera effects panel: a strip with one button per effect (effect-0 .. effect-11),
// names from CameraEffectName_<name>. With WebGL every button also carries a small
// live preview of the camera with that effect, as in the original app. Browser only.

import { effectEntries, tr } from './play-util.js';
import { button, setPressed, markOverlay, playSound } from './ui-bits.js';

const FALLBACK_NAMES = { V2Mirror: 'Double Mirror' };
const THUMB = { width: 96, height: 128 }; // 3:4 like the photo, drawn at twice the CSS size

// onPreviews(targets | null): called with [{ id, canvas }] while the panel is open, null when it closes.
export function createEffectsPanel(ctx, { effects, webgl = true, current = 0, onPick, onClose, onPreviews }) {
  const { h, i18n } = ctx;
  const entries = effectEntries(effects, { webgl });
  const buttons = new Map();
  const thumbs = [];
  const withThumbs = !!(webgl && onPreviews);
  let restoreOverlay = null;

  const list = h('div', { class: 'play-fx-list', attrs: { role: 'listbox' } });
  for (const e of entries) {
    const label = tr(i18n, e.key, FALLBACK_NAMES[e.name] || e.name);
    const b = button(ctx, {
      testid: e.testid,
      cls: 'play-fx-item',
      label,
      onClick: () => {
        playSound(ctx, 'button');
        setCurrent(e.id);
        if (onPick) onPick(e.id);
      },
    });
    b.dataset.effect = String(e.id);
    if (withThumbs) {
      const canvas = h('canvas', { class: 'play-fx-thumb', attrs: { width: String(THUMB.width), height: String(THUMB.height), 'aria-hidden': 'true' } });
      b.insertBefore(canvas, b.firstChild);
      b.classList.add('has-thumb');
      thumbs.push({ id: e.id, canvas });
    }
    buttons.set(e.id, b);
    list.appendChild(b);
  }
  const close = button(ctx, {
    testid: 'effects-close', cls: 'play-fx-close', icon: 'check', sprite: 'icon_dismiss_cross', title: 'Close',
    onClick: () => { if (onClose) onClose(); },
  });
  const sheet = h('div', { class: 'play-fx-sheet' }, list, close);
  const el = h('div', { class: 'play-fx', attrs: { role: 'dialog' } }, sheet);
  el.hidden = true;
  el.addEventListener('click', (ev) => {
    if (ev.target === el && onClose) onClose();
  });

  function setCurrent(id) {
    for (const [eid, b] of buttons) setPressed(b, eid === id);
  }
  setCurrent(current);

  return {
    el,
    entries,
    get open() { return !el.hidden; },
    show() {
      if (!el.hidden) return;
      el.hidden = false;
      restoreOverlay = markOverlay('effects');
      if (withThumbs) onPreviews(thumbs);
      const sel = [...buttons.values()].find((b) => b.classList.contains('is-selected'));
      if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
    },
    hide() {
      if (el.hidden) return;
      el.hidden = true;
      if (withThumbs) onPreviews(null);
      if (restoreOverlay) { restoreOverlay(); restoreOverlay = null; }
    },
    setCurrent,
    destroy() {
      if (withThumbs && !el.hidden) onPreviews(null);
      if (restoreOverlay) { restoreOverlay(); restoreOverlay = null; }
    },
  };
}
