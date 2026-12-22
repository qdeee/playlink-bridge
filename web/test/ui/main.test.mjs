import test from 'node:test';
import assert from 'node:assert/strict';
import { completeFragment, parseFragment, shouldRegisterSw, demoView, demoOverlay, formatLogEntry } from '../../js/main.js';

test('fragment: join keys pass through, page keys are taken out', () => {
  const f = parseFragment('#h=192.168.1.2&p=47000&u=abcdefgh&debug=1&w=x&f=y&t=z');
  assert.equal(f.debug, true);
  assert.equal(f.demo, null);
  assert.equal(f.joinHash, '#h=192.168.1.2&p=47000&u=abcdefgh&w=x&f=y&t=z');
  assert.equal(parseFragment('').joinHash, '');
  assert.equal(parseFragment('#debug=0').debug, false);
  assert.equal(parseFragment('#h=1&lang=pt-BR').lang, 'pt-BR');
  assert.equal(parseFragment('#h=1&lang=../x').lang, '');
  assert.equal(parseFragment('#h=1&rec=1').rec, true);
  assert.equal(parseFragment('#h=1&rec=1').joinHash, '#h=1');
});

test('fragment: demo and overlay', () => {
  assert.deepEqual(parseFragment('#demo=holding:look-at-tv').demo, { index: false, screen: 'holding', variant: 'look-at-tv' });
  assert.deepEqual(parseFragment('#demo=name').demo, { index: false, screen: 'name', variant: null });
  assert.equal(parseFragment('#demo').demo.index, true);
  assert.equal(parseFragment('#demo=').demo.index, true);
  assert.deepEqual(parseFragment('#demo=joined&overlay=popup:failed:reconnect').overlay, { id: 'popup', args: ['failed', 'reconnect'] });
});

test('service worker only on secure origins', () => {
  assert.equal(shouldRegisterSw({ protocol: 'https:', hostname: 'example.invalid' }), true);
  assert.equal(shouldRegisterSw({ protocol: 'http:', hostname: 'localhost' }), true);
  assert.equal(shouldRegisterSw({ protocol: 'http:', hostname: '127.0.0.1' }), true);
  assert.equal(shouldRegisterSw({ protocol: 'http:', hostname: '192.168.1.5' }), false);
  assert.equal(shouldRegisterSw({ protocol: 'file:', hostname: '' }), false);
  assert.equal(shouldRegisterSw(null), false);
});

test('demo view picks the variant or the first demo', () => {
  const demos = [{ variant: 'a', data: { x: 1 } }, { variant: 'b', data: { x: 2 } }];
  assert.deepEqual(demoView('s', 'b', demos), { screen: 's', variant: 'b', data: { x: 2 }, seq: 1 });
  assert.deepEqual(demoView('s', null, demos), { screen: 's', variant: 'a', data: { x: 1 }, seq: 1 });
  assert.deepEqual(demoView('s', 'zz', demos), { screen: 's', variant: 'a', data: { x: 1 }, seq: 1 });
  assert.deepEqual(demoView('s', 'v', undefined), { screen: 's', variant: 'v', data: {}, seq: 1 });
});

test('demo overlays', () => {
  assert.deepEqual(demoOverlay({ id: 'popup', args: ['gamefull'] }).popup, { reason: 'gamefull', reconnect: false });
  assert.deepEqual(demoOverlay({ id: 'popup', args: ['failed', 'reconnect'] }).popup, { reason: 'failed', reconnect: true });
  assert.deepEqual(demoOverlay({ id: 'pause', args: [] }).overlays, [{ id: 'pause', data: {} }]);
  assert.equal(demoOverlay({ id: 'leave', args: [] }).local, 'leave');
  assert.equal(demoOverlay({ id: 'bad-connection', args: [] }).lastRxAgo, 9000);
  assert.equal(demoOverlay(null).popup, null);
});

test('log entries format', () => {
  assert.equal(formatLogEntry('x'), 'x');
  assert.equal(formatLogEntry({ t: 0, level: 'info', msg: 'hi' }), '00:00:00.000 info hi');
  assert.equal(formatLogEntry({ level: 'warn', message: 'm', data: { a: 1 } }), 'warn m {"a":1}');
  assert.equal(formatLogEntry(null), '');
});

test('the bare address gets its join keys from the bridge', async () => {
  const asked = [];
  const from = (body, ok = true) => async (url, opts) => { asked.push([url, opts.cache]); return { ok, json: async () => body }; };
  const join = { join: 'h=192.168.1.2&p=47000&u=a&w=x&f=y&t=z&g=frantics&lang=ru&rec=1' };
  const f = await completeFragment('', from(join), 7);
  assert.deepEqual(asked, [['join.json?7', 'no-store']]);
  assert.equal(f.joinHash, '#h=192.168.1.2&p=47000&u=a&w=x&f=y&t=z');
  assert.deepEqual([f.gameId, f.lang, f.rec], ['frantics', 'ru', true]);
  const own = await completeFragment('#lang=de&debug=1', from(join));
  assert.deepEqual([own.lang, own.debug, own.gameId], ['de', true, 'frantics']);
  asked.length = 0;
  assert.equal((await completeFragment('#h=1', from(join))).joinHash, '#h=1'); // a full link asks nobody
  assert.ok((await completeFragment('#demo', from(join))).demo);
  assert.deepEqual(asked, []);
  assert.equal((await completeFragment('', from({}, false))).joinHash, '');
  assert.equal((await completeFragment('', async () => { throw new Error('offline'); })).joinHash, '');
});
