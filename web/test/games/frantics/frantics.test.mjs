import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Writer, Reader, frame, unframe, toHalf, fromHalf, encodeHello, encodeFields, decodeFields,
  applyState, decodePlayerData, decodeScreen, TYPE, TRANSFER,
} from '../../../js/games/frantics/wire.js';
import { createFranticsProtocol, indexIn, nameAt, stateClassOf } from '../../../js/games/frantics/protocol.js';
import { createMachine, uiName } from '../../../js/games/frantics/machine.js';
import { CATALOGUE } from '../../../js/games/frantics/catalogue.js';

const hex = (b) => Buffer.from(b).toString('hex');

test('packed ints match UNET', () => {
  for (const [v, want] of [[0, '00'], [240, 'f0'], [241, 'f101'], [2287, 'f8ff'], [2288, 'f90000'], [22241, 'f94df1'], [67824, 'fa f0 08 01']]) {
    const b = new Writer().packed(v).done();
    assert.equal(hex(b), want.replace(/ /g, ''), String(v));
    assert.equal(new Reader(b).packed(), v);
  }
});

test('half floats round trip', () => {
  for (const v of [0, 1, -1, 0.5, -0.25, 0.333]) assert.ok(Math.abs(fromHalf(toHalf(v)) - v) < 1e-3, String(v));
  assert.equal(toHalf(1), 0x3c00);
  assert.equal(toHalf(-1), 0xbc00);
});

test('frames carry length and type', () => {
  const f = frame(25500, Uint8Array.of(1, 2, 3));
  assert.equal(hex(f), '03009c63010203');
  assert.deepEqual(unframe(f), { type: 25500, payload: Uint8Array.of(1, 2, 3) });
  assert.equal(unframe(f.subarray(0, 5)), null);
});

test('hello: device id, client kind, build number', () => {
  assert.equal(hex(encodeHello('ab')), '02006162' + '09004d6f62696c65735632' + 'f94df1');
});

test('message fields follow the catalogue', () => {
  const tilt = encodeFields('GyroAxisMessage', { gravityX: 1, gravityY: -0.5, isDeviceUpsideDown: false });
  assert.equal(hex(tilt), '003c00b800');
  assert.equal(hex(encodeFields('ButtonDownMessage', { ButtonId: 0 })), '00');
  const bid = encodeFields('Final.BidMessage', { BidValue: 25, SelectedStand: 2 });
  assert.equal(hex(bid), '1902');
  assert.deepEqual(decodeFields('Final.BidMessage', bid), { BidValue: 25, SelectedStand: 2 });
  const photo = encodeFields('AvatarDataMessage', { PhotoData: Uint8Array.of(0xff, 0xd8), Name: 'Bo' });
  assert.equal(hex(photo), '0200ffd8' + '0200426f');
  const choice = encodeFields('SabotagePlayerChoiceMessage', { TargetPlayerGUID: 'x', SabotageType: 3 });
  assert.equal(hex(choice), '010078' + '03000000');
});

test('state properties are read by their index in name order', () => {
  const props = CATALOGUE.states.CustClientState.map(([n]) => n);
  const at = (n) => props.indexOf(n);
  const w = new Writer()
    .u8(at('ClaimedAvatars')).u16(2).u8(3).u8(7)
    .u8(at('IsFullState')).bool(true)
    .u8(at('OrderedPlayersGuids')).u16(1).string('p1')
    .u8(at('SabotageCooldown')).float(1.5)
    .u8(at('UIState')).u8(22);
  const s = {};
  const changed = applyState('CustClientState', w.done(), s);
  assert.deepEqual(changed, ['ClaimedAvatars', 'IsFullState', 'OrderedPlayersGuids', 'SabotageCooldown', 'UIState']);
  assert.deepEqual(s.ClaimedAvatars, [3, 7]);
  assert.deepEqual(s.OrderedPlayersGuids, ['p1']);
  assert.equal(s.SabotageCooldown, 1.5);
  assert.equal(uiName('Cust', s.UIState), 'CUSTOMIZE_AVATAR');
  assert.equal(uiName('Jog', 2), 'LOOK_AT_TV');
  assert.throws(() => applyState('CustClientState', Uint8Array.of(200), {}));
});

test('player records', () => {
  const w = new Writer().string('guid-1').int32(4).int32(-1).blob(Uint8Array.of(9, 9)).bool(false).bool(true)
    .string('Ann').string('XX1').int32(123).bool(false).bool(true).string('0123');
  const p = decodePlayerData(w.done());
  assert.deepEqual({ ...p, photo: [...p.photo] },
    { guid: 'guid-1', avatarId: 4, colorId: -1, photo: [9, 9], deleted: false, reinit: true, name: 'Ann', isAI: true });
  const sw = new Writer().u16(1).string('Jog').u8(0).u8(1).u8(0).done();
  assert.deepEqual(decodeScreen(sw), { name: 'Jog', loading: true, names: ['Jog'], echo: new Writer().u16(1).string('Jog').done() });
});

test('message numbers within a level', () => {
  assert.equal(indexIn('Cust', 'VibrateMessage'), 0);
  assert.equal(indexIn('Cust', 'PhotoTakenMessage'), 6);
  assert.equal(stateClassOf('Cust'), 'CustClientState');
  assert.equal(indexIn('Cust', 'CustClientState'), 11);
  assert.equal(nameAt('Bouncy', 7), 'GyroAxisMessage');
  assert.equal(nameAt('Final', 9), 'Final.BidMessage');
});

function harness() {
  const sent = [];
  const machine = createMachine({
    clock: { now: () => 0 }, profile: { saved: () => ({ name: '' }), saveProfile() {} },
    store: { put: (k) => 'blob:' + k },
  });
  const timers = [];
  const proto = createFranticsProtocol({
    machine, log: { info() {}, debug() {}, warn() {} }, timing: { assign: 1000 }, uid: 'me',
    sendContent: (tid, bytes) => { sent.push({ tid, ...unframe(bytes) }); return Promise.resolve(true); },
    connTimer: (ms, why) => timers.push(why), clearConnTimer: () => timers.push('clear'), onAssigned() {},
  });
  const deliver = (type, payload = new Uint8Array(0)) => proto.onContent(TRANSFER.reliable, frame(type, payload));
  return { sent, machine, proto, deliver, timers };
}

test('joining: ready and hello, the first level switch assigns', () => {
  const { sent, proto, deliver, machine } = harness();
  proto.onJoined();
  assert.deepEqual(sent.map((m) => m.type), [TYPE.ready, TYPE.hello]);
  assert.equal(proto.assigned, false);
  const screen = new Writer().u16(1).string('Cust').u8(0).u8(0).u8(1).done();
  deliver(TYPE.screen, screen);
  assert.equal(proto.assigned, true);
  assert.equal(sent[2].type, TYPE.screenLoaded);
  assert.equal(hex(sent[2].payload), hex(new Writer().u16(1).string('Cust').done()));
  assert.equal(machine.state.level, 'Cust');
});

test('an auction on top of a game: the answer names both, the auction shows', () => {
  const { sent, deliver, machine } = harness();
  const chu = (w) => w.string('Chu').u8(0).u8(0).u8(1);
  deliver(TYPE.screen, chu(new Writer().u16(1)).done());
  deliver(TYPE.screen, chu(new Writer().u16(2)).string('Auction').u8(1).u8(1).u8(0).done());
  assert.equal(hex(sent.at(-1).payload), hex(new Writer().u16(2).string('Chu').string('Auction').done()));
  assert.equal(machine.state.level, 'Auction');
  const at = (l) => CATALOGUE.states[l + 'ClientState'].findIndex(([n]) => n === 'UIState');
  deliver(1706, Uint8Array.of(at('Chu'), 5)); // a late word from the game below
  assert.equal(machine.state.ui, '');
  deliver(206, Uint8Array.of(at('Auction'), 22));
  assert.equal(machine.state.ui, 'AUCTION');
  // the auction has loaded: the same list again does not blank the screen
  deliver(TYPE.screen, chu(new Writer().u16(2)).string('Auction').u8(1).u8(0).u8(1).done());
  assert.equal(machine.state.ui, 'AUCTION');
  deliver(TYPE.screen, chu(new Writer().u16(1)).done());
  assert.equal(machine.state.level, 'Chu');
});

test('a level learns its id from the first state and then sends by name', () => {
  const { sent, deliver, machine } = harness();
  deliver(TYPE.screen, new Writer().u16(1).string('Cust').u8(0).u8(0).u8(1).done());
  const ui = CATALOGUE.states.CustClientState.findIndex(([n]) => n === 'UIState');
  deliver(7 * 100 + 11, Uint8Array.of(ui, 22)); // made-up level id 7
  assert.equal(machine.state.ui, 'CUSTOMIZE_AVATAR');
  assert.equal(machine.view.screen, 'name');
  machine.actions.profileName('Bo');
  assert.equal(machine.view.screen, 'selfie');
  machine.actions.photoTaken();
  assert.equal(sent.at(-1).type, 706);
  deliver(7 * 100 + 11, Uint8Array.of(ui, 23));
  assert.equal(machine.view.screen, 'fr-play');
  assert.equal(machine.view.variant, 'FINISHED');
  machine.actions.frEverybodyReady();
  assert.equal(sent.at(-1).type, 710);
  machine.actions.frTilt(0.5, 0, false);
  assert.equal(sent.at(-1).type, 712);
  assert.equal(sent.at(-1).tid, TRANSFER.unreliable);
});

test('player records reach the machine', () => {
  const { deliver, machine } = harness();
  const rec = (guid, name, del = false) => new Writer().string(guid).int32(1).int32(-1).blob(Uint8Array.of(1)).bool(del)
    .bool(false).string(name).string('X').int32(1).bool(false).bool(false).string('s').done();
  deliver(TYPE.playerData, rec('me', 'Bo'));
  deliver(TYPE.playerData, rec('p2', 'Al'));
  assert.deepEqual(machine.state.players.map((p) => [p.name, p.me, p.photoUrl]), [['Bo', true, 'blob:fr-player-me'], ['Al', false, 'blob:fr-player-p2']]);
  deliver(TYPE.playerData, rec('p2', 'Al', true));
  assert.deepEqual(machine.state.players.map((p) => p.name), ['Bo']);
});

test('a shake is a fast turn or a hard jolt', async () => {
  const { isShake } = await import('../../../js/games/frantics/screens/play.js');
  assert.equal(isShake({ rotationRate: { alpha: 300, beta: 0, gamma: 0 } }), true); // 5.2 rad/s
  assert.equal(isShake({ rotationRate: { alpha: 100, beta: 50, gamma: 0 }, acceleration: { x: 1, y: 1, z: 1 } }), false);
  assert.equal(isShake({ rotationRate: { alpha: null }, acceleration: { x: 3, y: 3, z: 0 } }), true);
  assert.equal(isShake({}), false);
});
