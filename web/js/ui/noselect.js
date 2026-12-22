// A controller has nothing to select: quick taps on the page must not mark
// words, nor make the browser offer to translate or look them up. The styles
// (base.css) say so too; this covers the browsers that go their own way.
const FIELDS = 'input, textarea, select, [contenteditable]';
const CONTROLS = 'button, a, label, summary, [role="button"], ' + FIELDS;
const inside = (target, list) => !!(target && target.closest && target.closest(list));

export function keepUnselected(doc) {
  doc.addEventListener('selectstart', (ev) => {
    const el = ev.target && ev.target.closest ? ev.target : ev.target && ev.target.parentElement; // may be a text node
    if (!inside(el, FIELDS)) ev.preventDefault();
  });
  // Frantics: a tap beside the controls means nothing, so the browser gets
  // no double tap out of two of them. Its controls are all real buttons.
  doc.addEventListener('touchend', (ev) => {
    if (ev.cancelable && inside(ev.target, '.fr') && !inside(ev.target, CONTROLS)) ev.preventDefault();
  }, { passive: false });
}
