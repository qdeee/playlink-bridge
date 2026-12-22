import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogQueue, REC } from '../../js/ui/recorder.js';

test('log lines wait for the link and go out in order, in batches', () => {
  let up = false;
  const sent = [];
  const q = createLogQueue({ now: () => 99, send: (now, e) => { if (up) sent.push([now, e.map((x) => x.msg)]); return up; } });
  for (let i = 0; i < REC.batch + 1; i++) q.add({ t: i, level: 'info', msg: 'm' + i });
  q.flush();
  assert.equal(q.size, REC.batch + 1);
  up = true;
  q.flush();
  assert.equal(q.size, 0);
  assert.equal(sent.length, 2);
  assert.equal(sent[0][0], 99);
  assert.deepEqual(sent[1][1], ['m' + REC.batch]);
});

test('a long wait keeps the newest lines, cut to size', () => {
  const q = createLogQueue({ send: () => false });
  for (let i = 0; i < REC.keep + 5; i++) q.add({ t: i, level: 'info', msg: 'x' });
  assert.equal(q.size, REC.keep);
  let got;
  const r = createLogQueue({ send: (n, e) => { got = e; return true; } });
  r.add({ t: 1, level: 'info', msg: 'y'.repeat(REC.msgMax * 2) });
  r.flush();
  assert.equal(got[0].msg.length, REC.msgMax);
});
