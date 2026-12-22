import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../scripts/session.mjs';
import { Writer, TYPE, encodeFields } from '../../js/games/frantics/wire.js';
import { indexIn } from '../../js/games/frantics/protocol.js';

const hex = (b) => Buffer.from(b).toString('hex');
const at = (s) => `2026-01-01T10:00:${String(s).padStart(2, '0')}.000Z`;
const line = (s, kind, o) => JSON.stringify({ time: at(s), kind, uid: 'phone-1', ...o });
const screen = (name) => hex(new Writer().bytes(Uint8Array.of(1, 0)).string(name).bytes(Uint8Array.of(0, 0, 1)).done());

const SESSION = [
  line(1, 'down', { id: 1, type: TYPE.screen, hex: screen('Bouncy') }),
  line(2, 'down', { id: 1, type: 1200, hex: hex(encodeFields('VibrateMessage')) }),
  line(3, 'up', { id: 2, type: 1200 + indexIn('Bouncy', 'GyroAxisMessage'), hex: hex(encodeFields('GyroAxisMessage', { gravityX: 0.5, gravityY: 0 })) }),
  line(4, 'up', { id: 1, type: 1200 + indexIn('Bouncy', 'ButtonDownMessage'), hex: hex(encodeFields('ButtonDownMessage', { ButtonId: 3 })) }),
  line(40, 'mark', { msg: '#1 on fr-play:MOVEMENT' }),
  line(39, 'log', { level: 'info', msg: 'view x' }), // sent late
  '{"time":"2026-01-01T10', // cut off
].join('\n');

test('names Frantics messages, hides the tilt stream, sorts by time', () => {
  const out = render(SESSION);
  assert.equal(out.length, 5);
  assert.match(out[0], /=== LEVEL Bouncy ===/);
  assert.match(out[1], /<- Bouncy\.VibrateMessage/);
  assert.match(out[2], /-> Bouncy\.ButtonDownMessage .*3/);
  assert.match(out[3], /info view x/);
  assert.match(out[4], /!! BUG #1 on fr-play:MOVEMENT/);
  assert.match(render(SESSION, { all: true }).join('\n'), /GyroAxisMessage .*0\.5/);
});

test('--marks keeps what is near a mark; other games show their JSON', () => {
  assert.equal(render(SESSION, { marks: 5 }).length, 2);
  assert.match(render(line(1, 'up', { json: { TypeString: 'Foo', a: 1 } }))[0], /-> Foo {"a":1}/);
});
