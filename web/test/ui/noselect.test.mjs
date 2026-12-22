import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { keepUnselected } from '../../js/ui/noselect.js';

const on = {};
keepUnselected({ addEventListener: (name, fn) => { on[name] = fn; } });
// an element that sits inside the given kinds of elements
const el = (...kinds) => ({ closest: (list) => (list.split(', ').some((k) => kinds.includes(k)) ? {} : null) });
const stopped = (name, target) => {
  let hit = false;
  on[name]({ target, cancelable: true, preventDefault() { hit = true; } });
  return hit;
};

test('no text gets selected, except in a field', () => {
  assert.equal(stopped('selectstart', el('.fr')), true);
  assert.equal(stopped('selectstart', { parentElement: el() }), true); // a text node
  assert.equal(stopped('selectstart', el('input')), false);
});

test('taps beside the controls of Frantics are swallowed, others go through', () => {
  assert.equal(stopped('touchend', el('.fr')), true);
  assert.equal(stopped('touchend', el('.fr', 'button')), false);
  assert.equal(stopped('touchend', el('.fr', 'input')), false);
  assert.equal(stopped('touchend', el()), false);
});

test('the page asks not to be translated', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, /<html[^>]* translate="no"/);
  assert.match(html, /<meta name="google" content="notranslate">/);
});
