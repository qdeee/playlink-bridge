// The Frantics controller screen in its two looks: our own and the app's art.
// All names and pictures here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, findTestId, fire } from '../../ui/fakedom.mjs';
import { screenEnv } from '../../ui/screen-env.mjs';
import { EN } from '../../../js/i18n/en.js';
import * as play from '../../../js/games/frantics/screens/play.js';
import { SLOTS, NO_ART, readArt, readTexts, pickLanguage, loadArt, applyArt, slotBackground } from '../../../js/games/frantics/art.js';
import { ownLook } from '../../../js/games/frantics/page.js';
import { createMachine, pickSabotage, NO_SABOTAGE, SABOTAGES } from '../../../js/games/frantics/machine.js';
import { CATALOGUE } from '../../../js/games/frantics/catalogue.js';
import { encodeFields } from '../../../js/games/frantics/wire.js';

const { mapPoint, launchVector, controlsKey, mapKey, maskAllows, MAP_ASPECT } = play;
const { ctxFor } = screenEnv(EN);

test('a tap on the arena map counts from its bottom-left corner', () => {
  const rect = { left: 10, top: 20, width: 300, height: 400 };
  assert.deepEqual(mapPoint(10, 420, rect), { x: 0, y: 0 });
  assert.deepEqual(mapPoint(310, 20, rect), { x: 1, y: 1 });
  assert.deepEqual(mapPoint(160, 120, rect), { x: 0.5, y: 0.75 });
  assert.deepEqual(mapPoint(-50, 9000, rect), { x: 0, y: 0 }); // outside: clamped
  assert.equal(MAP_ASPECT, 768 / 1024);
});

test('the launcher sends where the finger is, as the app does, at most at full power', () => {
  const rect = { width: 200, height: 300 };
  const half = launchVector(50, 0, rect); // pulled right by half the pad
  assert.deepEqual([half.x, half.y, half.power], [0.5, -0, 0.5]);
  const down = launchVector(0, 100, rect); // pulled down, towards the player: the console shoots up
  assert.deepEqual([down.x, down.y, down.power], [0, -1, 1]);
  const far = launchVector(300, 400, rect);
  assert.ok(Math.abs(Math.hypot(far.x, far.y) - 1) < 1e-9);
  assert.equal(far.power, 1);
});

test('controls are rebuilt for what shapes them, not for the counters', () => {
  const a = controlsKey('ACTION_BUTTON', { ActionButtonInteractable: true, CoinsCount: 1 }, []);
  assert.equal(a, controlsKey('ACTION_BUTTON', { ActionButtonInteractable: true, CoinsCount: 99, CrownsCount: 2 }, []));
  assert.notEqual(a, controlsKey('ACTION_BUTTON', { ActionButtonInteractable: false }, []));
  assert.notEqual(a, controlsKey('ACTION_SWIPE', { ActionButtonInteractable: true }, []));
  const m = controlsKey('MINE_PLACEMENT', { CurrentRound: 1 }, []);
  assert.notEqual(m, controlsKey('MINE_PLACEMENT', { CurrentRound: 2 }, []));
  const p = controlsKey('PLAYER_CHOICE', {}, [{ guid: 'a' }, { guid: 'b' }]);
  assert.notEqual(p, controlsKey('PLAYER_CHOICE', {}, [{ guid: 'a' }, { guid: 'b', photoUrl: 'blob:x' }]));
});

test('somebody dropping out does not restart the sabotage timer or replace a button', () => {
  const three = { SabotageCooldown: 3, SabotagesDisabled: false, AlivePlayerGUIDs: ['b', 'c'] };
  const two = { ...three, AlivePlayerGUIDs: ['b'] };
  for (const v of ['SABOTAGE_TIMER', 'ACTION_BUTTON', 'ACTION_LAUNCHER', 'BUTTON_STATE', 'MOVEMENT']) {
    assert.equal(controlsKey(v, three, []), controlsKey(v, two, []), v);
  }
  assert.notEqual(controlsKey('DEAD', three, []), controlsKey('DEAD', two, [])); // whom to choose from
  assert.notEqual(controlsKey('PLAYER_CHOICE', three, []), controlsKey('PLAYER_CHOICE', two, []));

  const data = { level: 'Final', state: three, players: [] };
  const { root, inst } = mountDemo('SABOTAGE_TIMER', null, data);
  const before = findTestId(root, 'fr-timer');
  assert.ok(before);
  inst.update({ screen: 'fr-play', variant: 'SABOTAGE_TIMER', seq: 2, data: { ...data, state: two } });
  assert.ok(findTestId(root, 'fr-timer') === before);
  inst.unmount();
});

test('the arena map of a state is the round\'s, counted from 1, also in a tutorial', () => {
  assert.equal(mapKey({ IsTutorial: true, CurrentRound: 2 }), 1);
  assert.deepEqual([1, 2, 3].map((r) => mapKey({ CurrentRound: r })), [0, 1, 2]);
  assert.deepEqual([mapKey({}), mapKey({ CurrentRound: 9 })], [0, 0]);
});

test('a mine goes only where the mask is white', () => {
  // 2 x 2: the top row white, the bottom row black
  const mask = { width: 2, height: 2, data: Uint8Array.of(255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255) };
  assert.equal(maskAllows(mask, 0.25, 0.75), true);
  assert.equal(maskAllows(mask, 0.75, 0.25), false);
  assert.equal(maskAllows(mask, 1, 1), true); // the very edge stays inside
  assert.equal(maskAllows(mask, 0, 0), false);
  assert.equal(maskAllows(null, 0.5, 0.5), true);
});

test('the art manifest keeps only safe files, colours and known slots', () => {
  const a = readArt({
    colors: { accent: '#0af', background: 'rgb(1, 2, 3)', text: 'url(evil)', surface: 'red; x: y', nonsense: '#fff' },
    font: 'font.otf',
    images: {
      button: 'b.png', pad: '../up.png', tv: 'http://x/y.png', win: 'w.exe', lose: 7, unknownSlot: 'u.png',
      'chairMap.2': 'm2.webp', 'chairMap.Chair': 'mc.png', chairMap: 'm.png', 'mine.a.b': 'x.png', coin: 'c.svg',
    },
    tint: ['button', 'pad', 'nope', 5],
  }, 'base/');
  assert.equal(a.has, true);
  assert.deepEqual(a.colors, { accent: '#0af', background: 'rgb(1, 2, 3)' });
  assert.equal(a.font, 'base/font.otf');
  assert.deepEqual(Object.keys(a.images).sort(), ['button', 'chairMap', 'chairMap.2', 'chairMap.Chair']);
  assert.equal(a.image('button'), 'base/b.png');
  assert.equal(a.image('pad'), null);
  assert.equal(a.tinted(a.image('button')), true);
  assert.equal(a.tinted(a.image('chairMap')), false);
  assert.equal(readArt({ font: '../f.ttf' }, 'b/').font, null);
  for (const bad of [null, 'x', 3, []]) assert.equal(readArt(bad, 'b/'), NO_ART);
  assert.equal(NO_ART.has, false);
  assert.equal(NO_ART.image('button'), null);
});

test('a slot is looked up for the round, then the level, then alone', () => {
  const a = readArt({ images: { 'chairMap.2': 'r2.png', 'chairMap.Chair': 'lvl.png', chairMap: 'any.png', button: 'b.png' } }, '');
  assert.equal(a.image('chairMap', 'Chair', 2), 'r2.png');
  assert.equal(a.image('chairMap', 'Chair', 1), 'lvl.png');
  assert.equal(a.image('chairMap', 'Chair', 0), 'lvl.png');
  assert.equal(a.image('chairMap', 'Other', undefined), 'any.png');
  assert.equal(a.image('button', 'Jog'), 'b.png');
  assert.equal(a.image('mine', 'Chair', 1), null);
  assert.equal(a.image('chairMap', 'Chair', 'tutorial'), 'lvl.png');
});

test('the art is there when the build holds it and our own look was not asked for', async () => {
  const asked = [];
  const fetchWith = (manifest) => async (url) => {
    asked.push(url);
    return manifest ? { ok: true, json: async () => manifest } : { ok: false };
  };
  assert.equal(await loadArt('frantics/', { fetch: fetchWith(null) }), NO_ART);
  const art = await loadArt('frantics/', { fetch: fetchWith({ images: { button: 'b.png' }, colors: { background: '#111' } }) });
  assert.equal(art.has, true);
  assert.equal(art.image('button'), 'frantics/art/b.png');
  assert.deepEqual(asked, ['frantics/art/manifest.json', 'frantics/art/manifest.json']);
  assert.equal(await loadArt('frantics/', { fetch: fetchWith({ images: { button: 'b.png' } }), own: true }), NO_ART);
  assert.equal(asked.length, 2); // our own look: nothing is fetched
  assert.equal(await loadArt('frantics/', { fetch: async () => { throw new Error('offline'); } }), NO_ART);
});

test('look=own in the link asks for our own look', () => {
  assert.equal(ownLook('#g=frantics&look=own'), true);
  assert.equal(ownLook('#look=own&g=frantics'), true);
  assert.equal(ownLook('look=own'), true);
  assert.equal(ownLook('#g=frantics&look=other'), false);
  assert.equal(ownLook('#g=frantics&outlook=own'), false);
  assert.equal(ownLook(''), false);
  assert.equal(ownLook(undefined), false);
});

test('colours go on as variables; a tinted picture is also its own mask', () => {
  const document = installFakeDom();
  const body = document.createElement('div');
  applyArt(body, readArt({ colors: { accent: '#0af', highlight: '#ff0' } }, ''));
  assert.equal(body.style.getPropertyValue('--fr-accent'), '#0af');
  assert.equal(body.style.getPropertyValue('--fr-lemon'), '#ff0');
  const el = document.createElement('div');
  assert.equal(slotBackground(el, null), false);
  assert.equal(el.classList.contains('fr-art'), false);
  assert.equal(slotBackground(el, 'a/b.png', true), true);
  assert.equal(el.style.backgroundImage, 'url("a/b.png")');
  assert.equal(el.style.maskImage, 'url("a/b.png")');
  assert.ok(el.classList.contains('fr-art') && el.classList.contains('fr-tinted'));
  slotBackground(el, 'a/c.png');
  assert.equal(el.style.maskImage, '');
  assert.equal(el.classList.contains('fr-tinted'), false);
});

function mountDemo(variant, art, data) {
  const document = installFakeDom();
  const ctx = ctxFor(document, art ? { assets: { frantics: { art } } } : {});
  const demo = play.demos.find((d) => d.variant === variant);
  const view = { screen: 'fr-play', variant, data: data || demo.data, seq: 1 };
  const inst = play.mount(ctx, view);
  return { ctx, inst, view, root: ctx.el.firstChild };
}

test('every demo of the controller mounts and updates in every look', () => {
  const app = readArt({ tint: ['button'], images: Object.fromEntries(Object.keys(SLOTS).map((s) => [s, `${s}.png`])) }, 'art/');
  for (const art of [null, app]) {
    for (const demo of play.demos) {
      const { inst, view, root } = mountDemo(demo.variant, art);
      assert.equal(root.dataset.look, art ? 'app' : 'own', demo.variant);
      assert.equal(root.dataset.ui, demo.variant);
      inst.update({ ...view, data: { ...view.data, state: { ...view.data.state, CoinsCount: 7 } } });
      assert.equal(findTestId(root, 'fr-coins').textContent, '7');
      inst.unmount();
    }
  }
});

test('the big button: our own with its word, the app\'s with its picture', () => {
  const own = mountDemo('ACTION_BUTTON', null);
  const b = findTestId(own.root, 'fr-button');
  assert.equal(b.classList.contains('pictured'), false);
  assert.equal(b.textContent, 'PRESS');
  fire(b, 'pointerdown');
  fire(b, 'pointerup');
  assert.deepEqual(own.ctx.game.calls, [['frButton', 0, true], ['frButton', 0, false]]);
  own.inst.unmount();

  const art = readArt({ tint: ['button'], images: { button: 'b.png', 'buttonIcon.Walk': 'walk.png' } }, 'art/');
  const app = mountDemo('ACTION_BUTTON', art); // the demo's level is Walk
  const pb = findTestId(app.root, 'fr-button');
  assert.ok(pb.classList.contains('pictured'));
  assert.equal(pb.textContent, '');
  assert.equal(pb.getAttribute('aria-label'), 'PRESS');
  const [face, icon] = pb.childNodes;
  assert.equal(face.style.backgroundImage, 'url("art/b.png")');
  assert.ok(face.classList.contains('fr-tinted'));
  assert.equal(icon.style.backgroundImage, 'url("art/walk.png")');
  app.inst.unmount();
});

test('Chair: tap the map, confirm, and the spot goes to the console', () => {
  const { ctx, root, inst } = mountDemo('MINE_PLACEMENT', null);
  const map = findTestId(root, 'fr-map');
  const confirm = findTestId(root, 'fr-mine-confirm');
  assert.equal(confirm.disabled, true);
  fire(map, 'pointerdown', { clientX: 25, clientY: 20 }); // the fake map is 100 x 100
  assert.equal(confirm.disabled, false);
  confirm.click();
  assert.deepEqual(ctx.game.calls, [['frMinimap', 0.25, 0.8]]);
  assert.ok(map.classList.contains('done'));
  fire(map, 'pointerdown', { clientX: 90, clientY: 90 }); // placed: no second mine
  confirm.click();
  assert.equal(ctx.game.calls.length, 1);
  inst.unmount();
});

test('Chair: the machine sends the spot counted from the centre of the map', () => {
  const sent = [];
  const machine = createMachine({
    clock: { now: () => 0 }, profile: { saved: () => ({ name: '' }), saveProfile() {} }, store: { put: (k) => 'blob:' + k },
  });
  machine.attach({ uid: 'me', sendLevel: (name, fields, unreliable) => { sent.push([name, fields, unreliable]); return true; } });
  machine.actions.frMinimap(0.25, 0.75);
  assert.deepEqual(sent, [['MinimapClickMessage', { ClickPosition: { x: -0.25, y: 0.25 } }, undefined]]);
});

// ---------------------------------------------------------------- every level

function machineWith(level) {
  const sent = [];
  const machine = createMachine({
    clock: { now: () => 0 }, profile: { saved: () => ({ name: '' }), saveProfile() {} }, store: { put: (k) => 'blob:' + k },
  });
  machine.attach({ uid: 'me', sendLevel: (name, fields) => { sent.push([name, fields]); return true; } });
  if (level) machine.onLevel(level);
  return { machine, sent };
}

test('every screen state of every level has a screen of its own', () => {
  const names = new Set(Object.values(CATALOGUE.uiStates.common));
  for (const [level, own] of Object.entries(CATALOGUE.uiStates)) {
    if (level !== 'common') for (const n of Object.values(own)) names.add(n);
  }
  assert.ok(names.size > 30);
  for (const ui of names) {
    const document = installFakeDom();
    const ctx = ctxFor(document, {});
    const inst = play.mount(ctx, { screen: 'fr-play', variant: ui, data: { level: 'X', state: {}, players: [] }, seq: 1 });
    // the fallback for a state the screen does not know shows its name
    assert.equal(findTestId(ctx.el.firstChild, 'fr-unknown'), null, ui);
    inst.unmount();
  }
  const document = installFakeDom();
  const ctx = ctxFor(document, {});
  play.mount(ctx, { screen: 'fr-play', variant: 'LEVEL_77', data: { level: 'X', state: {}, players: [] }, seq: 1 });
  assert.equal(findTestId(ctx.el.firstChild, 'fr-unknown').textContent, 'X / LEVEL_77');
});

test('every message a phone sends has an action that sends it', () => {
  // server to phone only, or not used by the app's own phone screens
  const notSent = new Set(['VibrateMessage', 'LockBombWarningMessage', 'PsychoBombWarningMessage',
    'ChairNotifyShootingMessage', 'WalkHandOffCompleteMessage']);
  const all = new Set();
  const by = {};
  for (const [level, list] of Object.entries(CATALOGUE.levels)) {
    for (const n of [...CATALOGUE.shared, ...list]) {
      if (n.endsWith('ClientState') || notSent.has(n)) continue;
      all.add(n);
      (by[n] = by[n] || []).push(level);
    }
  }
  const seen = new Set();
  for (const [name, levels] of Object.entries(by)) {
    for (const level of levels) {
      const { machine, sent } = machineWith(level);
      const a = machine.actions;
      a.frCustomize(); a.frEverybodyReady(); a.frReady(); a.frSkip(); a.frButton(0, true); a.frButton(0, false);
      a.frSwipe(1, 2); a.frLaunch(0, 1, true); a.frTilt(0, 0, false); a.frCalibrated(0); a.frChoose('g', false, 12);
      a.frChoose('g', true, 12); a.frSabotageReady(); a.frMinimap(0, 0); a.frBid(3, 1); a.frTrap(1, 2, 0);
      for (const step of ['answer', 'started', 'heard', 'read']) a.frSecret(step);
      a.frPickGame(10); a.frWalkReady(); a.photoTaken(); a.frAnimal(3);
      for (const [n] of sent) seen.add(n);
    }
    void name;
  }
  seen.add('AvatarDataMessage'); // sent when the profile is confirmed, see the lobby test below
  assert.deepEqual([...all].filter((n) => !seen.has(n)), []);
});

test('a player choice: pick, then accept; the sabotage is one of the level\'s', () => {
  assert.equal(pickSabotage('Jog', false, () => 0.99), 14);
  assert.equal(pickSabotage('Jog', false, () => 0), 254);
  assert.equal(pickSabotage('Jog', true, () => 0.99), 254); // tutorial: the first
  assert.equal(pickSabotage('Chu', false), NO_SABOTAGE);
  assert.deepEqual(SABOTAGES.Final, [140]);

  const data = {
    level: 'Final', me: 'a', state: { AlivePlayerGUIDs: ['a', 'b', 'c'] },
    players: [{ guid: 'a', name: 'Me', me: true }, { guid: 'b', name: 'Alex' }, { guid: 'c', name: 'Sam' }, { guid: 'd', name: 'Out' }],
  };
  assert.deepEqual(play.choosable(data).map((p) => p.guid), ['b', 'c']);
  assert.deepEqual(play.choosable({ ...data, state: {} }).map((p) => p.guid), ['b', 'c', 'd']);
  const { ctx, root, inst } = mountDemo('PLAYER_CHOICE', null, data);
  assert.equal(findTestId(root, 'fr-player-d'), null);
  assert.equal(findTestId(root, 'fr-sabotage').textContent, 'Sabotage: Earthquake');
  const accept = findTestId(root, 'fr-choice-accept');
  assert.equal(accept.disabled, true);
  findTestId(root, 'fr-player-c').click();
  findTestId(root, 'fr-player-b').click();
  accept.click();
  accept.click();
  findTestId(root, 'fr-player-c').click(); // accepted: no more picks
  assert.deepEqual(ctx.game.calls, [['frChoose', 'c', false, 140], ['frChoose', 'b', false, 140], ['frChoose', 'b', true, 140]]);
  inst.unmount();
});

test('out of the round: whom to sabotage, as soon as the console allows it', () => {
  const data = (state, level = 'Ice') => ({
    level, me: 'a', players: [{ guid: 'a', name: 'A', me: true }, { guid: 'b', name: 'B' }, { guid: 'c', name: 'C' }],
    state: { AlivePlayerGUIDs: ['b'], IngamePlayerGUIDs: ['a', 'b', 'c'], SabotagesDisabled: false, ...state },
  });
  const { ctx, root, inst } = mountDemo('DEAD', null, data({ SabotagesDisabled: true }));
  assert.equal(findTestId(root, 'fr-choice-accept'), null);
  inst.update({ screen: 'fr-play', variant: 'DEAD', seq: 2, data: data({}) });
  assert.equal(findTestId(root, 'fr-player-c'), null); // out as well
  findTestId(root, 'fr-player-b').click();
  findTestId(root, 'fr-choice-accept').click();
  assert.deepEqual(ctx.game.calls.at(-1).slice(0, 3), ['frChoose', 'b', true]);
  assert.ok(SABOTAGES.Ice.includes(ctx.game.calls.at(-1)[3]));
  inst.unmount();
  assert.equal(play.canSabotage(data({ AlivePlayerGUIDs: [] })), false);
  assert.equal(play.canSabotage(data({}, 'Chu')), false); // no sabotages there
});

test('the machine sends a pick as a sabotage, or in Hot and Rocket as a gift', () => {
  const jog = machineWith('Jog');
  jog.machine.actions.frChoose('b', false, 12);
  jog.machine.actions.frChoose('b', true, 12);
  assert.deepEqual(jog.sent, [['SabotagePlayerChoiceMessage', { TargetPlayerGUID: 'b', SabotageType: 12 }]]);
  const hot = machineWith('Hot');
  hot.machine.actions.frChoose('b', false);
  hot.machine.actions.frChoose('b', true);
  assert.deepEqual(hot.sent, [['GiftPartRequestMessage', { TargetPlayerGuid: 'b', Accepted: false }],
    ['GiftPartRequestMessage', { TargetPlayerGuid: 'b', Accepted: true }]]);
  const rocket = machineWith('Rocket');
  rocket.machine.actions.frChoose('b', true);
  assert.deepEqual(rocket.sent, [['RocketPartGiftMessage', { TargetPlayerGuid: 'b', Accepted: true }]]);
});

test('Auction: pick a lot, set the bid, bid once', () => {
  assert.equal(play.bidLimit({ CoinsCount: 120 }), 120);
  assert.equal(play.bidLimit({ CoinsCount: 120, MoneyForBidding: 30 }), 30);
  assert.equal(play.bidLimit({}), 0);
  const { ctx, root, inst } = mountDemo('AUCTION', null);
  const bid = findTestId(root, 'fr-bid');
  const slider = findTestId(root, 'fr-bid-slider');
  assert.equal(bid.disabled, true);
  assert.equal(findTestId(root, 'fr-lot-3'), null); // three lots in the demo
  findTestId(root, 'fr-lot-2').click();
  slider.value = '500'; // more than the player has
  fire(slider, 'input');
  assert.equal(findTestId(root, 'fr-bid-value').textContent, '120');
  slider.value = '45';
  fire(slider, 'input');
  bid.click();
  bid.click();
  assert.deepEqual(ctx.game.calls, [['frBid', 45, 2]]);
  inst.unmount();

  const auction = machineWith('Auction');
  auction.machine.actions.frBid(45, 2);
  const final = machineWith('Final');
  final.machine.actions.frBid(7.6, 0);
  assert.deepEqual(auction.sent, [['BidMessage', { BidValue: 45, SelectedStand: 2 }]]);
  assert.deepEqual(final.sent, [['Final.BidMessage', { BidValue: 8, SelectedStand: 0 }]]);

  const shown = mountDemo('BID_ITEM', null);
  assert.equal(findTestId(shown.root, 'fr-bid-lot').textContent, '2');
  assert.equal(findTestId(shown.root, 'fr-bid-own').textContent, '45');
  shown.inst.unmount();
});

test('Trappy: a trap goes on a free field between the start and the last row', () => {
  const s = play.demos.find((d) => d.variant === 'PLACE_TRAPS').data.state;
  assert.deepEqual(play.fieldsOf(new Uint8Array([1, 0, 3, 0, 9])), [{ x: 1, y: 0 }, { x: 3, y: 0 }]);
  const grid = play.trapGrid(s);
  assert.deepEqual([grid.w, grid.h], [5, 9]);
  assert.equal(grid.at(2, 5), 'spikes');
  assert.equal(grid.at(0, 3), 'obstacle');
  assert.equal(grid.at(1, 0), 'player');
  assert.equal(grid.at(2, 8), 'balloon');
  assert.equal(play.trapAllowed(grid, 2, 2), true);
  assert.equal(play.trapAllowed(grid, 2, 1), false); // the start rows
  assert.equal(play.trapAllowed(grid, 0, 8), false); // the last row
  assert.equal(play.trapAllowed(grid, 0, 3), false); // taken
  assert.equal(play.trapAllowed(grid, 5, 3), false); // off the grid

  const { ctx, root, inst } = mountDemo('PLACE_TRAPS', null);
  const confirm = findTestId(root, 'fr-trap-confirm');
  assert.equal(findTestId(root, 'fr-traps-left').textContent, '2');
  assert.equal(findTestId(root, 'fr-cell-0-3').disabled, true);
  findTestId(root, 'fr-cell-0-3').click();
  assert.equal(confirm.disabled, true);
  findTestId(root, 'fr-cell-3-4').click();
  confirm.click();
  confirm.click();
  assert.deepEqual(ctx.game.calls, [['frTrap', 3, 4, 0]]);
  inst.unmount();
  const m = machineWith('Trappy');
  m.machine.actions.frTrap(3, 4, 1);
  assert.deepEqual(m.sent, [['TrapPositionMessage', { x: 3, y: 4, TrapType: 1 }]]);
  // a trap placed: the console counts down and the grid is offered again
  assert.notEqual(controlsKey('PLACE_TRAPS', s, []), controlsKey('PLACE_TRAPS', { ...s, TrapCount: 1 }, []));
});

test('Secret: answer the fox, hear the mission, read the message', () => {
  const call = mountDemo('FOX_CALL', null);
  findTestId(call.root, 'fr-fox-answer').click();
  assert.deepEqual(call.ctx.game.calls, [['frSecret', 'answer']]);
  call.inst.unmount();

  const talk = mountDemo('FOX_TALK', null);
  assert.equal(findTestId(talk.root, 'fr-mission').textContent, 'Make sure Alex wins the next game');
  const heard = findTestId(talk.root, 'fr-fox-heard');
  heard.click();
  heard.click();
  assert.deepEqual(talk.ctx.game.calls, [['frSecret', 'started'], ['frSecret', 'heard']]);
  talk.inst.unmount();

  const read = mountDemo('WAIT_FOR_READ_MESSAGE', null);
  assert.equal(findTestId(read.root, 'fr-mission').textContent, 'Collect the most coins in the next game');
  findTestId(read.root, 'fr-fox-read').click();
  assert.deepEqual(read.ctx.game.calls, [['frSecret', 'read']]);
  read.inst.unmount();

  const m = machineWith('Secret');
  for (const step of ['answer', 'started', 'heard', 'read', 'nonsense']) m.machine.actions.frSecret(step);
  assert.deepEqual(m.sent.map((x) => x[0]), ['AcceptedCallMessage', 'FoxPhoneCallStartedMessage',
    'FoxPhoneCallCompletedMessage', 'CallCompletedMessage']);
});

test('Secret: the console only rings, the phone goes through the call by itself', () => {
  const { machine } = machineWith('Secret');
  const ring = { UIState: 22, MissionType: 2 };
  machine.onState('Secret', ring, ['UIState', 'MissionType']);
  assert.equal(machine.view.variant, 'FOX_CALL');
  machine.actions.frSecret('answer');
  assert.equal(machine.view.variant, 'FOX_TALK');
  machine.onState('Secret', { ...ring, CoinsCount: 5 }, ['CoinsCount']); // does not ring again
  assert.equal(machine.view.variant, 'FOX_TALK');
  machine.actions.frSecret('started');
  assert.equal(machine.view.variant, 'FOX_TALK');
  machine.actions.frSecret('heard');
  assert.equal(machine.view.variant, 'WAIT_FOR_READ_MESSAGE');
  machine.actions.frSecret('read');
  assert.equal(machine.view.variant, 'LOOK_AT_TV');
  machine.onState('Secret', ring, ['UIState']); // rung anew
  assert.equal(machine.view.variant, 'FOX_CALL');
});

test('Walk: one game is picked from the list, to play or to practise', () => {
  const a = mountDemo('SHOW_GAMELIST', null); // games 10, 12 and 15 (Secret: no practice round)
  assert.equal(findTestId(a.root, 'fr-game-10').textContent, 'Jog');
  assert.equal(findTestId(a.root, 'fr-game-15').textContent, 'Secret');
  assert.ok(findTestId(a.root, 'fr-game-practice-15') === null);
  findTestId(a.root, 'fr-game-practice-12').click();
  findTestId(a.root, 'fr-game-10').click(); // one pick only
  assert.deepEqual(a.ctx.game.calls, [['frPickGame', 12, 1]]);
  a.inst.unmount();
  const b = mountDemo('SHOW_GAMELIST', null);
  findTestId(b.root, 'fr-game-10').click();
  assert.deepEqual(b.ctx.game.calls, [['frPickGame', 10, 2]]);
  b.inst.unmount();
  const tip = mountDemo('SHOW_TACTICAL', null);
  findTestId(tip.root, 'fr-walk-ready').click();
  assert.deepEqual(tip.ctx.game.calls, [['frWalkReady']]);
  tip.inst.unmount();
  const m = machineWith('Walk');
  m.machine.actions.frPickGame(10);
  m.machine.actions.frWalkReady();
  assert.deepEqual(m.sent, [['LoadSceneMessage', { LevelId: 10, Mode: 2 }], ['EmptyMessage', undefined]]);
});

test('Hot: the held button fills over the time the console gives', () => {
  const { root, inst } = mountDemo('ACTION_BUTTON', null,
    { level: 'Hot', state: { ActionButtonInteractable: true, UseProgressButton: true, ProgressButtonDuration: 2.5 }, players: [] });
  const face = findTestId(root, 'fr-button').childNodes[0];
  assert.equal(face.childNodes[0].style.getPropertyValue('--fr-fill-s'), '2.5s');
  inst.update({ screen: 'fr-play', variant: 'ACTION_BUTTON', seq: 2,
    data: { level: 'Hot', state: { ActionButtonInteractable: true, UseProgressButton: true, ProgressButtonDuration: 2.5, ActionButtonDoAttract: true }, players: [] } });
  assert.ok(root.classList.contains('attract'));
  inst.unmount();
});

test('the new messages encode by the catalogue', () => {
  assert.deepEqual([...encodeFields('TrapPositionMessage', { x: 3, y: 4, TrapType: 1 })], [3, 4, 1, 0, 0, 0]);
  assert.deepEqual([...encodeFields('GiftPartRequestMessage', { TargetPlayerGuid: 'ab', Accepted: true })], [2, 0, 97, 98, 1]);
  assert.deepEqual([...encodeFields('LoadSceneMessage', { LevelId: 10, Mode: 2 })], [10, 2]);
  assert.deepEqual([...encodeFields('BidMessage', { BidValue: 45, SelectedStand: 2 })], [45, 2]);
  assert.deepEqual([...encodeFields('EmptyMessage', undefined)], []);
  assert.deepEqual([...encodeFields('SabotagePlayerChoiceMessage', { TargetPlayerGUID: 'a', SabotageType: 254 })], [1, 0, 97, 254, 0, 0, 0]);
});

test('lobby: name, selfie, then the animal, and only then the profile goes out', async () => {
  const { machine, sent } = machineWith('Cust');
  const cust = Object.entries(CATALOGUE.uiStates.Cust).find(([, n]) => n === 'CUSTOMIZE_AVATAR')[0];
  machine.onState('Cust', { UIState: Number(cust), ClaimedAvatars: [2] }, ['UIState', 'ClaimedAvatars']);
  assert.equal(machine.view.screen, 'name');
  machine.actions.profileName('Bo');
  assert.equal(machine.view.screen, 'selfie');
  await machine.actions.profilePhoto({ jpeg: Uint8Array.of(0xff, 0xd8, 1) });
  assert.deepEqual([machine.view.screen, machine.view.variant], ['fr-play', 'CHOOSE_ANIMAL']);
  assert.deepEqual(sent, []); // nothing confirmed yet
  // the console's record of the player and a change of taken animals keep the choice on screen
  machine.onPlayer({ guid: 'me', name: '', avatarId: 4, isAI: false });
  machine.onState('Cust', { UIState: Number(cust), ClaimedAvatars: [2, 4] }, ['ClaimedAvatars']);
  assert.equal(machine.view.variant, 'CHOOSE_ANIMAL');
  assert.equal(machine.view.data.players[0].avatarId, 4);
  machine.actions.frAnimal(7);
  machine.actions.frAnimal(99); // no such animal
  machine.actions.frProfileDone();
  machine.actions.frProfileDone();
  assert.deepEqual(sent.map((x) => x[0]), ['SelectAvatarMessage', 'AvatarDataMessage']);
  assert.deepEqual(sent[0][1], { AvatarId: 7 });
  assert.equal(sent[1][1].Name, 'Bo');
  assert.equal(machine.view.variant, 'CUSTOMIZE_AVATAR'); // on to the shake
});

test('lobby: the animal screen marks the player\'s own and greys out the taken ones', () => {
  const { ctx, root, inst } = mountDemo('CHOOSE_ANIMAL', null); // mine is 5; 3, 5 and 9 are taken
  assert.equal(findTestId(root, 'fr-animal-0'), null); // the found animal first, the grid only when asked for
  findTestId(root, 'fr-animal-change').click();
  assert.ok(findTestId(root, 'fr-animal-5').classList.contains('chosen'));
  assert.equal(findTestId(root, 'fr-animal-5').disabled, false);
  assert.equal(findTestId(root, 'fr-animal-3').disabled, true);
  assert.equal(findTestId(root, 'fr-animal-0').textContent, 'Chicken');
  assert.ok(findTestId(root, 'fr-animal-12') === null);
  findTestId(root, 'fr-animal-5').click(); // already mine: just back
  assert.equal(findTestId(root, 'fr-found').textContent, 'Hound');
  findTestId(root, 'fr-animal-change').click();
  findTestId(root, 'fr-animal-0').click();
  findTestId(root, 'fr-animal-done').click();
  assert.deepEqual(ctx.game.calls, [['frAnimal', 0], ['frProfileDone']]);
  inst.unmount();
});

test('lobby: a pick moves the marks and keeps the cards', () => {
  const { inst, view, root } = mountDemo('CHOOSE_ANIMAL', null);
  findTestId(root, 'fr-animal-change').click();
  const card = findTestId(root, 'fr-animal-7');
  const data = { ...view.data, state: { ...view.data.state, ClaimedAvatars: [7] },
    players: view.data.players.map((p) => (p.me || p.guid === view.data.me ? { ...p, avatarId: 7 } : p)) };
  inst.update({ ...view, data, seq: 2 });
  assert.equal(findTestId(root, 'fr-animal-7'), card);
  assert.ok(card.classList.contains('chosen'));
  assert.equal(findTestId(root, 'fr-animal-5').classList.contains('chosen'), false);
  assert.equal(findTestId(root, 'fr-animal-5').disabled, false); // free again
  findTestId(root, 'fr-animal-back').click();
  assert.equal(findTestId(root, 'fr-found').textContent, 'Giraffe');
  inst.update({ ...view, seq: 3 }); // and the found one follows the console too
  assert.equal(findTestId(root, 'fr-found').textContent, 'Hound');
  inst.unmount();
});

test('lobby: it listens to the tilt but shows no ring, only a button to allow motion', () => {
  const data = { level: 'Cust', state: { GyroInputEnabled: true }, players: [] };
  const { inst, root } = mountDemo('CUSTOMIZE_AVATAR', null, data);
  assert.equal(findTestId(root, 'fr-tilt'), null);
  assert.ok(findTestId(root, 'fr-motion-start'));
  inst.unmount();
  const done = mountDemo('FINISHED', null, data);
  assert.equal(findTestId(done.root, 'fr-tilt'), null);
  // out of the box: more shakes change the shape, then "that's me"
  assert.equal(findTestId(done.root, 'fr-everybody'), null);
  fire(findTestId(done.root, 'fr-customize'), 'pointerdown');
  fire(findTestId(done.root, 'fr-customize'), 'pointerup');
  assert.deepEqual(done.ctx.game.calls, [['frCustomize']]);
  findTestId(done.root, 'fr-shape-done').click();
  assert.equal(findTestId(done.root, 'fr-customize'), null);
  assert.ok(findTestId(done.root, 'fr-everybody'));
  done.inst.unmount();
});

test('the app\'s game titles: the language is picked and the texts are checked', async () => {
  const langs = ['en-gb', 'en-us', 'ru-ru', 'pt-br'];
  assert.equal(pickLanguage(langs, 'ru-RU'), 'ru-ru');
  assert.equal(pickLanguage(langs, 'pt'), 'pt-br');
  assert.equal(pickLanguage(langs, 'en-US'), 'en-us');
  assert.equal(pickLanguage(langs, 'zz'), 'en-gb');
  assert.equal(pickLanguage([], 'ru'), null);
  assert.deepEqual(readTexts({ titles: { Jog: 'Run', 'bad key': 'x', Chu: 5 }, howToWin: 'nonsense', other: { A: 'b' } }),
    { titles: { Jog: 'Run' }, howToWin: {}, missions: {}, gameMissions: {}, tips: {}, ui: {}, boosts: {}, boostNotes: {}, howToPlay: {} });
  const files = {
    'frantics/art/manifest.json': { images: { button: 'b.png' }, languages: ['en-gb', 'ru-ru', '../x'] },
    'frantics/art/texts/ru-ru.json': {
      titles: { Jog: 'Made-up title' }, howToWin: { Jog: 'Be first' }, missions: { 0: 'Help {0} to a crown' },
      gameMissions: { Jog: 'Ride the most' },
    },
  };
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(url);
    return files[url] ? { ok: true, json: async () => files[url] } : { ok: false };
  };
  const art = await loadArt('frantics/', { fetch: fetchFn, locale: 'ru' });
  assert.deepEqual(art.languages, ['en-gb', 'ru-ru']);
  assert.equal(art.texts.titles.Jog, 'Made-up title');
  const english = await loadArt('frantics/', { fetch: fetchFn, locale: 'en' }); // its file is missing: pictures only
  assert.equal(english.has, true);
  assert.deepEqual(english.texts.titles, {});
  assert.deepEqual(NO_ART.texts.titles, {});

  // on the screens: the intro names the game, Walk's list uses the titles
  const intro = mountDemo('LOOK_AT_TV', art, { level: 'Jog', state: {}, players: [] });
  intro.inst.update({ screen: 'fr-play', variant: 'INTRO', seq: 2, data: { level: 'Jog', state: {}, players: [] } });
  assert.equal(findTestId(intro.root, 'fr-title').textContent, 'Made-up title');
  assert.equal(findTestId(intro.root, 'fr-how').textContent, 'Be first');
  intro.inst.unmount();
  // the fox's missions in the app's words, with the player's name put in
  const talk = mountDemo('FOX_TALK', art);
  assert.equal(findTestId(talk.root, 'fr-mission').textContent, 'Help Alex to a crown');
  talk.inst.unmount();
  const own = mountDemo('FOX_TALK', art, { level: 'Secret', state: { MissionType: 4, NextGameName: 'jog' }, players: [] });
  assert.equal(findTestId(own.root, 'fr-mission').textContent, 'Ride the most');
  own.inst.unmount();
  const coins = mountDemo('FOX_TALK', art, { level: 'Secret', state: { MissionType: 2 }, players: [] });
  assert.equal(findTestId(coins.root, 'fr-mission').textContent, 'Collect the most coins in the next game'); // not in the file: ours
  coins.inst.unmount();
  const list = mountDemo('SHOW_GAMELIST', art);
  assert.equal(findTestId(list.root, 'fr-game-10').textContent, 'Made-up title');
  assert.equal(findTestId(list.root, 'fr-game-12').textContent, 'Bouncy'); // no title: the short name
  list.inst.unmount();
});

// ---------------------------------------------------------------- the app's wording, pictures and sounds

function appArt(texts = {}, manifest = {}) {
  const art = readArt({ images: { button: 'b.png', 'boost.12': 'sauce.png', 'buttonIcon.Jog': 'jog.png', tiltAny: 'g3.png' }, ...manifest }, 'art/');
  art.texts = readTexts(texts);
  return art;
}

// Counts what would be played; a fake of the browser's Audio.
function fakeAudio() {
  const made = [];
  class Audio {
    constructor(url) { this.url = url; this.loop = false; this.paused = false; this.on = {}; made.push(this); }
    addEventListener(ev, fn) { this.on[ev] = fn; }
    play() { return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const before = globalThis.Audio;
  globalThis.Audio = Audio;
  return { made, restore: () => { globalThis.Audio = before; } };
}

test('with the app\'s texts the screens speak its words, with ours for the rest', () => {
  const art = appArt({ ui: { lookAtTv: 'Watch the telly', accept: 'Take it' }, boosts: { 140: 'Quake' } });
  const tv = mountDemo('LOOK_AT_TV', art);
  assert.ok(tv.root.textContent.includes('Watch the telly'));
  tv.inst.unmount();
  const data = { level: 'Final', me: 'a', state: {}, players: [{ guid: 'a', name: 'Me', me: true }, { guid: 'b', name: 'Alex' }] };
  const choice = mountDemo('PLAYER_CHOICE', art, data);
  assert.equal(findTestId(choice.root, 'fr-choice-accept').textContent, 'Take it');
  assert.equal(findTestId(choice.root, 'fr-sabotage').textContent, 'Sabotage: Quake'); // "Sabotage" is ours, the name theirs
  choice.inst.unmount();
});

test('the fox\'s tip: the app\'s words for the key the console sent, and whom it is about', () => {
  const art = appArt({ tips: { CHAIR: 'This one bumped you:', MOST_COINS_YOU: 'You are rich' } });
  const players = [{ guid: 'a', name: 'Me', me: true }, { guid: 'b', name: 'Alex' }];
  const show = (state, a = art) => mountDemo('SHOW_TACTICAL', a, { level: 'Walk', me: 'a', state, players });
  const one = show({ TacticalGameKey: 'CHAIR', OtherPlayerGuid: 'b' });
  assert.equal(findTestId(one.root, 'fr-tip').textContent, 'This one bumped you:');
  assert.equal(findTestId(one.root, 'fr-tip-player').textContent, 'Alex');
  one.inst.unmount();
  const you = show({ TacticalGameKey: 'MOST_COINS_YOU', OtherPlayerGuid: '' });
  assert.equal(findTestId(you.root, 'fr-tip').textContent, 'You are rich');
  assert.ok(findTestId(you.root, 'fr-tip-player') === null);
  you.inst.unmount();
  const ours = show({ TacticalGameKey: 'CHAIR', OtherPlayerGuid: 'b' }, null);
  assert.ok(ours.root.textContent.includes('The fox has a tip for you'));
  assert.equal(findTestId(ours.root, 'fr-tip-player').textContent, 'Alex');
  ours.inst.unmount();
});

test('auction lots show the boost\'s picture and name when the app gave them', () => {
  const art = appArt({ boosts: { 12: 'Hot Sauce' } });
  const { root, inst, ctx } = mountDemo('AUCTION', art, { level: 'Auction', state: { Boosts: [12, 99], CoinsCount: 5 }, players: [] });
  const known = findTestId(root, 'fr-lot-0');
  assert.ok(known.classList.contains('pictured'));
  assert.equal(known.childNodes[0].style.backgroundImage, 'url("art/sauce.png")');
  assert.equal(known.textContent, 'Hot Sauce');
  assert.equal(findTestId(root, 'fr-lot-1').textContent, 'Lot2'); // no picture of that boost: its number
  known.click();
  findTestId(root, 'fr-bid').click();
  assert.deepEqual(ctx.game.calls, [['frBid', 0, 0]]);
  inst.unmount();
});

test('how to play: on the intro and behind the "?" of the top bar', () => {
  const art = appArt({ titles: { Chu: 'Made-up Fall' }, howToWin: { Chu: 'Land last' }, howToPlay: { 'Chu-0': 'Tilt to steer', 'Chu-1': 'Hold to open' } },
    { howToPlay: { Chu: ['gyro3d', 'button', 'nonsense'], 'bad level': ['button'] } });
  assert.deepEqual(art.howToPlay('Chu'), ['gyro3d', 'button', '']);
  assert.deepEqual(art.howToPlay('Jog'), []);
  const data = { level: 'Chu', state: {}, players: [] };
  const { root, inst } = mountDemo('LOOK_AT_TV', art, data);
  const help = findTestId(root, 'fr-help');
  assert.equal(help.hidden, false);
  assert.ok(findTestId(root, 'fr-how-to-play') === null);
  help.click();
  const rows = findTestId(root, 'fr-how-to-play').childNodes;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].textContent, 'Tilt to steer');
  assert.equal(rows[0].childNodes[0].style.backgroundImage, 'url("art/g3.png")');
  assert.equal(findTestId(root, 'fr-title').textContent, 'Made-up Fall');
  findTestId(root, 'fr-help-close').click();
  assert.ok(findTestId(root, 'fr-how-to-play') === null);
  // a new level closes it; a level without help has no "?"
  help.click();
  inst.update({ screen: 'fr-play', variant: 'LOOK_AT_TV', seq: 2, data: { level: 'Walk', state: {}, players: [] } });
  assert.ok(findTestId(root, 'fr-how-to-play') === null);
  assert.equal(help.hidden, true);
  inst.unmount();
  const own = mountDemo('LOOK_AT_TV', null, data);
  assert.equal(findTestId(own.root, 'fr-help').hidden, true);
  own.inst.unmount();
});

test('Secret with the app\'s sounds: the phone rings, the fox talks and his last word ends the call', () => {
  const art = appArt({}, { sounds: { ring: 'sound-ring.ogg', message: 'm.ogg', evil: '../x.ogg' }, voice: { 'en-gb': ['fox-1.ogg'], 'ru-ru': ['fox-ru.ogg', 'x.exe'] } });
  assert.equal(art.sound('ring'), 'art/sound-ring.ogg');
  assert.equal(art.sound('evil'), null);
  assert.deepEqual(art.voice('ru'), ['art/fox-ru.ogg']);
  assert.deepEqual(art.voice('de-DE'), ['art/fox-1.ogg']);
  assert.deepEqual(NO_ART.voice('en'), []);

  const audio = fakeAudio();
  try {
    const mountWith = (variant, sound) => {
      const document = installFakeDom();
      const ctx = ctxFor(document, { assets: { frantics: { art } }, sound });
      const demo = play.demos.find((d) => d.variant === variant);
      const inst = play.mount(ctx, { screen: 'fr-play', variant, data: demo.data, seq: 1 });
      return { ctx, inst, root: ctx.el.firstChild };
    };
    const on = { unlocked: true, muted: false, play() {} };
    const call = mountWith('FOX_CALL', on);
    assert.deepEqual(audio.made.map((a) => [a.url, a.loop]), [['art/sound-ring.ogg', true]]);
    call.inst.unmount();
    assert.equal(audio.made[0].paused, true); // the ring stops with the screen

    const talk = mountWith('FOX_TALK', on);
    const line = audio.made[1];
    assert.equal(line.url, 'art/fox-1.ogg'); // the test page is English
    assert.deepEqual(talk.ctx.game.calls, [['frSecret', 'started']]);
    line.on.ended();
    line.on.ended();
    findTestId(talk.root, 'fr-fox-heard').click();
    assert.deepEqual(talk.ctx.game.calls, [['frSecret', 'started'], ['frSecret', 'heard']]);
    talk.inst.unmount();

    // muted, or before the tap that unlocks audio: silence, and the button ends the call
    const before = audio.made.length;
    const quiet = mountWith('FOX_TALK', { unlocked: true, muted: true, play() {} });
    mountWith('FOX_CALL', { unlocked: false, muted: false, play() {} }).inst.unmount();
    assert.equal(audio.made.length, before);
    findTestId(quiet.root, 'fr-fox-heard').click();
    assert.deepEqual(quiet.ctx.game.calls, [['frSecret', 'started'], ['frSecret', 'heard']]);
    quiet.inst.unmount();
  } finally {
    audio.restore();
  }
});

// ---------------------------------------------------------------- the app's layout

test('the app\'s layout is used only when the build has the whole frame', () => {
  const frame = ['topBar', 'tabLeft', 'tabRight', 'buttonBase', 'wideButton', 'wideBase', 'roundButton',
    'timer', 'timerHand', 'panel', 'marker', 'ring', 'aimRing'];
  const images = Object.fromEntries(frame.map((s) => [s, s + '.png']));
  const whole = readArt({ images: { ...images, 'animal.hound': 'hound.png' } }, 'art/');
  const data = { level: 'Jog', me: 'a', state: {}, players: [{ guid: 'a', name: 'Me', me: true, avatarId: 5 }] };
  const app = mountDemo('LOOK_AT_TV', whole, data);
  assert.equal(app.root.dataset.layout, 'app');
  assert.equal(app.root.style.getPropertyValue('--fr-pic-topBar'), 'url("art/topBar.png")');
  // the bar shows whose phone this is: the animal the console gave it
  const portrait = findTestId(app.root, 'fr-portrait');
  assert.ok(portrait.classList.contains('known'));
  assert.equal(portrait.style.getPropertyValue('--fr-animal'), 'url("art/hound.png")');
  app.inst.update({ screen: 'fr-play', variant: 'LOOK_AT_TV', seq: 2, data: { ...data, players: [] } });
  assert.equal(portrait.classList.contains('known'), false);
  app.inst.unmount();

  // an older build (pictures, no frame) and our own look keep our layout
  delete images.topBar;
  const part = mountDemo('LOOK_AT_TV', readArt({ images }, 'art/'), data);
  assert.equal(part.root.dataset.layout, 'own');
  part.inst.unmount();
  const own = mountDemo('LOOK_AT_TV', null, data);
  assert.equal(own.root.dataset.layout, 'own');
  own.inst.unmount();
});

test('the lobby\'s animals are pictured when the build has them, and still named', () => {
  const art = readArt({ images: { 'animal.cow': 'cow.png' } }, 'art/');
  const { root, inst } = mountDemo('CHOOSE_ANIMAL', art);
  findTestId(root, 'fr-animal-change').click();
  const cow = findTestId(root, 'fr-animal-4');
  assert.ok(cow.classList.contains('pictured'));
  assert.equal(cow.childNodes[0].style.backgroundImage, 'url("art/cow.png")');
  assert.equal(cow.textContent, 'Cow');
  const elk = findTestId(root, 'fr-animal-2');
  assert.equal(elk.classList.contains('pictured'), false);
  assert.equal(elk.textContent, 'Elk');
  inst.unmount();
});

// ---------------------------------------------------------------- the app's layout of single screens

const FRAME_SLOTS = ['topBar', 'tabLeft', 'tabRight', 'buttonBase', 'wideButton', 'wideBase', 'roundButton',
  'timer', 'timerHand', 'panel', 'marker', 'ring', 'aimRing'];
function framedArt(more = {}, texts = {}) {
  const images = Object.fromEntries([...FRAME_SLOTS, 'roundBase', 'phone', 'hangUp', 'fox', 'message'].map((s) => [s, s + '.png']));
  const art = readArt({ images: { ...images, ...more } }, 'art/');
  art.texts = readTexts(texts);
  return art;
}

test('the app\'s layout of the fox\'s call: round buttons that answer and hang up', () => {
  const art = framedArt({}, { ui: { foxCaller: 'Mr Fox', foxSecret: 'Top secret from Mr Fox' } });
  const call = mountDemo('FOX_CALL', art);
  const answer = findTestId(call.root, 'fr-fox-answer');
  assert.ok(answer.classList.contains('fr-round'));
  assert.equal(answer.childNodes[0].style.backgroundImage, 'url("art/phone.png")');
  assert.ok(answer.getAttribute('aria-label'));
  answer.click();
  assert.deepEqual(call.ctx.game.calls, [['frSecret', 'answer']]);
  call.inst.unmount();

  const talk = mountDemo('FOX_TALK', art);
  assert.ok(talk.root.textContent.includes('Mr Fox'));
  assert.ok(talk.root.textContent.includes('00:00'));
  const hang = findTestId(talk.root, 'fr-fox-heard');
  assert.equal(hang.childNodes[0].style.backgroundImage, 'url("art/hangUp.png")');
  hang.click();
  hang.click();
  assert.deepEqual(talk.ctx.game.calls, [['frSecret', 'started'], ['frSecret', 'heard']]);
  talk.inst.unmount();

  const note = mountDemo('WAIT_FOR_READ_MESSAGE', art);
  assert.ok(note.root.textContent.includes('Top secret from Mr Fox'));
  findTestId(note.root, 'fr-fox-read').click();
  assert.deepEqual(note.ctx.game.calls, [['frSecret', 'read']]);
  note.inst.unmount();
});

test('an auction lot says what it is and does once picked', () => {
  const art = appArt({ boosts: { 12: 'Hot Sauce' }, boostNotes: { 12: 'Turns steering round' } });
  const { root, inst } = mountDemo('AUCTION', art, { level: 'Auction', state: { Boosts: [12, 99], CoinsCount: 5 }, players: [] });
  const about = findTestId(root, 'fr-lot-about');
  assert.equal(about.textContent, '');
  findTestId(root, 'fr-lot-0').click();
  assert.equal(about.textContent, 'Hot SauceTurns steering round');
  findTestId(root, 'fr-lot-1').click();
  assert.equal(about.textContent, '');
  inst.unmount();
});

test('Trappy: a field of the app\'s size is laid over the app\'s drawing of it', () => {
  const demo = play.demos.find((d) => d.variant === 'PLACE_TRAPS');
  const grid = play.trapGrid(demo.data.state);
  assert.deepEqual([grid.w, grid.h], [play.TRAP_MAP.w, play.TRAP_MAP.h]); // the demo is the app's field
  const art = readArt({ images: { trapMap: 'map.png' } }, 'art/');
  const { root, inst, ctx } = mountDemo('PLACE_TRAPS', art);
  const map = findTestId(root, 'fr-grid-map');
  assert.equal(map.style.backgroundImage, 'url("art/map.png")');
  const board = findTestId(root, 'fr-grid');
  assert.ok(board.classList.contains('pictured'));
  assert.equal(board.style.left, '21.85%');
  assert.equal(board.style.height, '74.59%');
  // it still places a trap
  const free = Array.from(board.childNodes).find((c) => !c.disabled);
  free.click();
  findTestId(root, 'fr-trap-confirm').click();
  assert.equal(ctx.game.calls.length, 1);
  assert.equal(ctx.game.calls[0][0], 'frTrap');
  inst.unmount();

  // a field of another size keeps the drawn grid
  const other = mountDemo('PLACE_TRAPS', art, { ...demo.data, state: { ...demo.data.state, FieldsSizeY: 8, BallonPosition: [2, 7] } });
  assert.ok(findTestId(other.root, 'fr-grid-map') === null);
  assert.ok(findTestId(other.root, 'fr-grid') !== null);
  other.inst.unmount();
});

test('the controls take the player\'s own colour when the build has the app\'s colours', () => {
  const art = readArt({ images: {}, playerColors: { byId: ['#3db1ff', 'url(x)'], default: '#ff7a5c' } }, 'art/');
  assert.equal(art.playerColor(0), '#3db1ff');
  assert.equal(art.playerColor(1), '#ff7a5c'); // not a colour: the default
  assert.equal(art.playerColor(undefined), '#ff7a5c');
  assert.equal(NO_ART.playerColor(0), null);
  assert.equal(readArt({ images: {} }, 'art/').playerColor(0), null);
  const data = { level: 'Jog', me: 'a', state: {}, players: [{ guid: 'a', name: 'Me', me: true, colorId: 0 }] };
  const { root, inst } = mountDemo('LOOK_AT_TV', art, data);
  assert.equal(root.style.getPropertyValue('--fr-accent'), '#3db1ff');
  inst.update({ screen: 'fr-play', variant: 'LOOK_AT_TV', seq: 2, data: { ...data, players: [] } });
  assert.equal(root.style.getPropertyValue('--fr-accent'), '#ff7a5c');
  inst.unmount();
  const own = mountDemo('LOOK_AT_TV', null, data);
  assert.equal(own.root.style.getPropertyValue('--fr-accent'), '');
  own.inst.unmount();
});

test('the app\'s layout: the launcher has the app\'s arrow, and a left-right level its groove', () => {
  const art = framedArt({ aimHead: 'h.png', aimShaft: 's.png', tiltLine: 'l.png', tiltRing: 'r.png', tiltDot: 'd.png' });
  art.howToPlay = (level) => (level === 'Bouncy' ? ['gyro2d', 'button'] : level === 'Chu' ? ['gyro3d'] : []);
  const shot = mountDemo('ACTION_LAUNCHER', art);
  const launcher = findTestId(shot.root, 'fr-launcher');
  assert.ok(Array.from(launcher.childNodes).some((c) => c.classList.contains('fr-aim')));
  shot.inst.unmount();
  const own = mountDemo('ACTION_LAUNCHER', null);
  assert.ok(!Array.from(findTestId(own.root, 'fr-launcher').childNodes).some((c) => c.classList.contains('fr-aim')));
  own.inst.unmount();

  const side = mountDemo('MOVEMENT', art, { level: 'Bouncy', state: {}, players: [] });
  assert.ok(findTestId(side.root, 'fr-tilt').parentNode.classList.contains('linear'));
  side.inst.unmount();
  const any = mountDemo('MOVEMENT', art, { level: 'Chu', state: {}, players: [] });
  assert.equal(findTestId(any.root, 'fr-tilt').parentNode.classList.contains('linear'), false);
  any.inst.unmount();
});

test('a count that changes bumps, and "?" waves when a game starts', () => {
  const data = { level: 'Jog', state: { CoinsCount: 5 }, players: [] };
  const { root, inst } = mountDemo('LOOK_AT_TV', framedArt(), data);
  const coins = findTestId(root, 'fr-coins').parentNode;
  const crowns = findTestId(root, 'fr-crowns').parentNode;
  assert.equal(coins.classList.contains('fr-bump'), false); // the first number is not a change
  assert.ok(findTestId(root, 'fr-help').classList.contains('fr-new'));
  inst.update({ screen: 'fr-play', variant: 'LOOK_AT_TV', seq: 2, data: { ...data, state: { CoinsCount: 9 } } });
  assert.equal(findTestId(root, 'fr-coins').textContent, '9');
  assert.ok(coins.classList.contains('fr-bump'));
  assert.equal(crowns.classList.contains('fr-bump'), false);
  inst.unmount();
});

const held = (deg, right = 0) => { // a phone at this pitch: 0 flat, 90 upright
  const a = deg * Math.PI / 180;
  return { x: right, y: -Math.sin(a), z: -Math.cos(a) };
};

test('steering counts from a phone held at 40 degrees, and small tilts do not count', () => {
  const { steer } = play;
  assert.deepEqual(steer(held(40)), { x: 0, y: 0, upsideDown: false });
  assert.deepEqual([steer(held(32)).y, steer(held(48)).y], [0, 0]);
  assert.equal(steer(held(0)).y, 1); // tipped away
  assert.equal(steer(held(80)).y, -1);
  assert.ok(Math.abs(steer(held(40, 0.4)).x - 0.7) < 1e-9);
  assert.equal(steer(held(0), 'Bouncy').y, 0); // left and right only
  assert.equal(steer({ x: 0, y: 0, z: 1 }).upsideDown, true);
});

test('gravity reads the same from iOS and from the others, which turn its sign', () => {
  const e = (x, y, z) => ({ accelerationIncludingGravity: { x, y, z } });
  assert.deepEqual(play.gravityOf(e(9.81, 0, -9.81), 0, true), { x: 1, y: 0, z: -1 });
  const other = play.gravityOf(e(-9.81, 0, 9.81), 0, false);
  assert.deepEqual([other.x, other.z], [1, -1]);
});

test('calibrating: hold the dot in the middle for a moment, no button', async () => {
  const listeners = {};
  const before = { add: globalThis.addEventListener, remove: globalThis.removeEventListener, dm: globalThis.DeviceMotionEvent, now: Date.now };
  globalThis.DeviceMotionEvent = function DeviceMotionEvent() {};
  globalThis.addEventListener = (name, fn) => { listeners[name] = fn; };
  globalThis.removeEventListener = (name) => { delete listeners[name]; };
  let clock = 1e6;
  try {
    const { root, ctx, inst } = mountDemo('CALIBRATE', null, { level: 'Chu', state: {}, players: [] });
    await new Promise((r) => setTimeout(r, 5)); // the sensor needs no permission here
    Date.now = () => clock;
    const sent = () => ctx.game.calls.filter((c) => c[0] === 'frCalibrated');
    const hold = (deg, ms) => {
      for (let t = 0; t < ms; t += 50) {
        clock += 50;
        const g = held(deg);
        listeners.devicemotion({ accelerationIncludingGravity: { x: 0, y: -9.81 * g.y, z: -9.81 * g.z } });
      }
    };
    hold(80, 3000);
    hold(40, 1500);
    hold(80, 300); // slipped: counts from the start again
    hold(40, 1500);
    assert.deepEqual(sent(), []);
    assert.equal(findTestId(root, 'fr-calibrate').hidden, true);
    hold(40, 700);
    hold(40, 3000);
    assert.deepEqual(sent(), [['frCalibrated', 0]]);
    inst.unmount();
  } finally {
    Date.now = before.now;
    globalThis.addEventListener = before.add;
    globalThis.removeEventListener = before.remove;
    globalThis.DeviceMotionEvent = before.dm;
  }
});

test('Chu: the ring to steer by and the parachute button on one screen', () => {
  const { root, ctx, inst } = mountDemo('BUTTON_STATE', null);
  assert.ok(findTestId(root, 'fr-tilt'));
  fire(findTestId(root, 'fr-button'), 'pointerdown');
  fire(findTestId(root, 'fr-button'), 'pointerup');
  assert.deepEqual(ctx.game.calls, [['frButton', 0, true], ['frButton', 0, false]]);
  inst.unmount();
});

test('tilt is read only in levels that have a message for it', () => {
  assert.equal(play.wantsTilt('Bouncy', { GyroInputEnabled: true }), true);
  assert.equal(play.wantsTilt('Bouncy', {}), false);
  assert.equal(play.wantsTilt('Chair', { GyroInputEnabled: true }), false);
});
