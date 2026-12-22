import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit } from '../../js/ui/noundo.js';

const edit = (...a) => { const r = applyEdit(...a); return r && [r.value, r.caret]; };

test('typing and pasting go in at the caret, over the selection', () => {
  assert.deepEqual(edit('Аня', 1, 1, 'insertText', 'л'), ['Аля'.replace('ля', 'лня'), 2]);
  assert.deepEqual(edit('Alex', 1, 3, 'insertText', 'b'), ['Abx', 2]);
  assert.deepEqual(edit('', 0, 0, 'insertFromPaste', 'a\nb'), ['a b', 3]);
});

test('deleting takes the selection, a character, a word or the line', () => {
  assert.deepEqual(edit('Alex', 4, 4, 'deleteContentBackward'), ['Ale', 3]);
  assert.deepEqual(edit('Alex', 0, 0, 'deleteContentBackward'), ['Alex', 0]);
  assert.deepEqual(edit('a😀', 3, 3, 'deleteContentBackward'), ['a', 1]);
  assert.deepEqual(edit('😀a', 0, 0, 'deleteContentForward'), ['a', 0]);
  assert.deepEqual(edit('Alex', 1, 3, 'deleteContentBackward'), ['Ax', 1]);
  assert.deepEqual(edit('big fox ', 8, 8, 'deleteWordBackward'), ['big ', 4]);
  assert.deepEqual(edit('big fox', 7, 7, 'deleteSoftLineBackward'), ['', 0]);
});

test('anything else is left to the browser', () => {
  assert.equal(edit('a', 1, 1, 'insertCompositionText', 'b'), null);
  assert.equal(edit('a', 0, 1, 'insertReplacementText', null), null);
  assert.equal(edit('a', 0, 1, 'deleteByCut', null), null);
});
