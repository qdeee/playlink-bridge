// Typing that leaves nothing to undo. iOS answers a shake of the phone with
// "Undo Typing" when the page has typing to undo, even after the field is
// gone, and the page misses the shakes meanwhile; Frantics' lobby wants the
// phone shaken right after the name. What a script writes into a field is
// not in that history, so the ordinary edits are done here instead of by the
// browser. Whatever is not handled (composed input, autocorrection) still
// works the browser's way.

// The field after an edit: { value, caret }, or null to leave it to the browser.
export function applyEdit(value, start, end, type, data) {
  const cut = (from, to, put = '') => ({ value: value.slice(0, from) + put + value.slice(to), caret: from + put.length });
  switch (type) {
    case 'insertText':
    case 'insertFromPaste':
      return typeof data === 'string' ? cut(start, end, data.replace(/[\r\n]+/g, ' ')) : null;
    case 'deleteByCut':
      return null; // the browser also has to fill the clipboard
    case 'deleteContentBackward':
      if (start !== end) return cut(start, end);
      return cut(start - (Array.from(value.slice(0, start)).pop() || '').length, end); // a whole emoji, not half
    case 'deleteContentForward':
      if (start !== end) return cut(start, end);
      return cut(start, end + (Array.from(value.slice(end))[0] || '').length);
    case 'deleteWordBackward':
      if (start !== end) return cut(start, end);
      return cut(value.slice(0, start).replace(/\S*\s*$/, '').length, end);
    case 'deleteSoftLineBackward':
    case 'deleteHardLineBackward':
      return start !== end ? cut(start, end) : cut(0, end);
    default:
      return null;
  }
}

export function keepOutOfUndo(input) {
  input.addEventListener('beforeinput', (ev) => {
    if (!ev.cancelable || ev.isComposing || input.selectionStart == null) return;
    const data = ev.data ?? (ev.dataTransfer ? ev.dataTransfer.getData('text/plain') : null);
    const next = applyEdit(input.value, input.selectionStart, input.selectionEnd, ev.inputType, data);
    if (!next) return;
    ev.preventDefault();
    input.value = next.value;
    input.setSelectionRange(next.caret, next.caret);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
