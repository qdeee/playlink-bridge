// Knowledge is Power machine: a session shaped like a capture of the real app
// (names and ids replaced), checking every message the page sends back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createMachine, obstaclesOf, linkingSides, GRACE_MS } from '../../../js/games/kip/machine.js';
import { checkGameMessage, cssColour, build } from '../../../js/games/kip/messages.js';
import { kt, pickTexts } from '../../../js/games/kip/ui.js';
import { EN, RU } from '../../../js/games/kip/texts.js';

const NS = 'KnowledgeIsPower.';

function fakeClock() {
  let now = 1000;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

function setup() {
  const clock = fakeClock();
  const sent = [];
  const uploads = [];
  let ids = 0;
  const saved = {};
  const machine = createMachine({
    clock,
    locale: 'ru-RU',
    uuid: () => `uuid-${++ids}`,
    sendMsg: (m) => { sent.push(m); return true; },
    deviceFields: () => ({ DeviceSize: 2, DeviceOS: 2, DeviceModel: 'Phone', DeviceType: 'Handheld', DeviceUID: 'uid', DeviceOperatingSystem: 'OS' }),
    profile: {
      saved: () => ({ name: '', characterId: '', isGuest: false, portrait: null, portraitId: '', profileDone: false, ...saved }),
      saveProfile: (p) => Object.assign(saved, p, { profileDone: true }),
      setPlayerId() {},
    },
    uploads: {
      image(jpeg, imgType, guid) {
        const up = { guid: guid || `guid-${uploads.length + 1}`, imgType, bytes: jpeg.length };
        uploads.push(up);
        sent.push({ TypeString: '(upload)', ...up });
        return up;
      },
    },
    store: { url: (g) => `blob:${g}`, put: (g) => `blob:${g}` },
  });
  const server = (type, fields = {}) => {
    const m = { TypeString: type, ...fields };
    assert.equal(checkGameMessage(m), null, type);
    assert.equal(machine.handle(m), true, type);
  };
  const take = () => sent.splice(0, sent.length);
  return { machine, clock, server, take, sent };
}

const holding = (type = 4, text = '') => ({ action: 5, time: 0, HoldingScreenText: text, HoldingScreenType: type, OtherPlayerIndex: -1, ShowPortraitPhotoControls: false });
const PLAYERS = [
  { SlotIndex: 0, Name: 'Ann', ImageGUID: 'g0', Colour: { r: 255, g: 255, b: 255, a: 255 }, Self: true, Away: false },
  { SlotIndex: 1, Name: 'Bob', ImageGUID: 'g1', Colour: { r: 255, g: 255, b: 255, a: 255 }, Self: false, Away: false },
];
const TRIVIA = {
  QuestionID: 'TRV1', QuestionText: 'Q?', QuestionDuration: 15,
  Answers: [0, 1, 2, 3].map((i) => ({ DisplayIndex: i, DisplayText: `A${i}`, IsCorrect: i === 3 })),
  PowerPlays: [], PowerPlayPlayers: PLAYERS, RoundType: 1,
};

test('profile: name, avatar claim, portrait twice around the profile', () => {
  const { machine, server, take } = setup();
  machine.onAssigned({ PlayerID: 2, SlotID: 0 }, true);
  assert.deepEqual(take().map((m) => m.TypeString), [NS + 'ClientRequestAvatarStatusMessage', 'DeviceInfoMessage']);
  assert.equal(machine.view.screen, 'joined');

  server('ClientQuizCommandMessage', { action: 31, time: 0 });
  assert.equal(machine.view.screen, 'name');
  assert.equal(machine.view.data.maxLength, 8);
  for (const id of ['COWGIRL', 'MOUNTAINEER', 'LOVER']) server(NS + 'ServerAvatarStatusMessage', { AvatarID: id, Available: id !== 'LOVER' });

  machine.actions.profileName('  Ann  ');
  assert.equal(machine.view.screen, 'kip-avatar');
  assert.deepEqual(machine.view.data.avatars.map((a) => a.available), [true, true, false]);

  machine.actions.kipPickAvatar('MOUNTAINEER');
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientRequestAvatarMessage', RequestID: 'uuid-1', AvatarID: 'MOUNTAINEER', Request: true }]);
  assert.equal(machine.view.data.pending, 'MOUNTAINEER');
  machine.actions.kipAvatarNext();
  assert.equal(machine.view.screen, 'kip-avatar', 'not confirmed yet');
  server(NS + 'ServerAvatarRequestResponseMessage', { RequestID: 'uuid-1', AvatarID: 'MOUNTAINEER', Available: true });
  server(NS + 'ServerAvatarStatusMessage', { AvatarID: 'MOUNTAINEER', Available: false });
  assert.equal(machine.view.data.selected, 'MOUNTAINEER');
  assert.equal(machine.view.data.avatars[1].available, true, 'my own avatar stays selectable');

  // changing the mind releases the old avatar first
  machine.actions.kipPickAvatar('COWGIRL');
  assert.deepEqual(take().map((m) => [m.AvatarID, m.Request]), [['MOUNTAINEER', false], ['COWGIRL', true]]);
  server(NS + 'ServerAvatarRequestResponseMessage', { RequestID: 'uuid-3', AvatarID: 'COWGIRL', Available: true });

  machine.actions.kipAvatarNext();
  assert.equal(machine.view.screen, 'selfie');
  machine.actions.profilePhoto({ jpeg: new Uint8Array([0xff, 0xd8, 1, 2]) });
  const out = take();
  assert.deepEqual(out.map((m) => m.TypeString), ['(upload)', 'ClientPlayerProfileMessage', '(upload)']);
  assert.equal(out[0].guid, out[2].guid);
  assert.equal(out[0].imgType, 2);
  assert.deepEqual(out[1], {
    TypeString: 'ClientPlayerProfileMessage', playerName: 'Ann', uppercasePlayerName: 'ANN', deviceCultureName: 'ru-RU', playerCardId: 'COWGIRL',
  });
  assert.equal(machine.view.screen, 'joined');

  // other players joining must not hide the start prompt
  server('ClientQuizCommandMessage', { action: 14, time: 0 });
  server('ClientHoldingScreenCommandMessage', holding(5));
  assert.deepEqual([machine.view.screen, machine.view.variant], ['continue', 'start']);
  machine.actions.startPressed();
  assert.deepEqual(take(), [{ TypeString: 'StartGameButtonPressedResponseMessage', Response: 9 }]);
});

test('category vote, request and the power pick', () => {
  const { machine, server, take, clock } = setup();
  const tint = (r, g, b) => ({ r, g, b, a: 1 });
  const choices = {
    CategoryChoices: ['One', 'Two', 'Three', 'Four'].map((t, i) => ({ DisplayText: t, Colour: tint(1, 0.784, 0.471), DoorIndex: 9 - i, ChoiceType: 8 })),
    BackgroundTint: tint(0.75, 0.69, 0.59), PrimaryTint: tint(0.71, 0.57, 0.32), SecondaryTint: tint(0.8, 0.65, 0.24),
  };
  server(NS + 'ServerCategorySelectChoices', choices);
  assert.equal(machine.view.screen, 'kip-category');
  assert.equal(machine.state.tints.background, 'rgb(191, 176, 150)');
  assert.equal(machine.view.data.choices[2].colour, 'rgb(255, 200, 120)');
  assert.equal(machine.view.data.choices[2].door, 7);
  machine.actions.kipChooseCategory(2);
  machine.actions.kipChooseCategory(1);
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientCategorySelectChoice', ChosenCategoryIndex: 2 }]);
  server(NS + 'ServerRequestCategorySelectChoice');
  assert.deepEqual(take(), [], 'already voted');

  server(NS + 'ServerBeginCategorySelectOverride', { DurationSeconds: 15, InitialCategorySelectChoice: 'Three', DoorIndex: 7 });
  assert.deepEqual([machine.view.variant, machine.view.data.category], ['override', 'Three']);
  clock.advance(1800);
  machine.actions.kipOverride();
  machine.actions.kipOverride();
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientCategorySelectOverride', DurationSeconds: 1.8 }]);
  server(NS + 'ServerStopCategorySelectOverride');
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientStopCategorySelectOverrideResponse', OverrideSent: true }]);
  assert.equal(machine.view.screen, 'holding');
  server(NS + 'ServerCategorySelectOverrideSuccess', { CategorySelectOverrideSuccess: true, CategorySelectOverridePlayerName: 'Ann' });

  // a player who never votes answers -1 when asked, and "not sent" for the power pick
  server(NS + 'ServerCategorySelectChoices', choices);
  server(NS + 'ServerRequestCategorySelectChoice');
  server(NS + 'ServerBeginCategorySelectOverride', { DurationSeconds: 15, InitialCategorySelectChoice: 'One', DoorIndex: 9 });
  server(NS + 'ServerStopCategorySelectOverride');
  assert.deepEqual(take(), [
    { TypeString: NS + 'ClientCategorySelectChoice', ChosenCategoryIndex: -1 },
    { TypeString: NS + 'ClientStopCategorySelectOverrideResponse', OverrideSent: false },
  ]);

  // without an offer (the power pick is already used) the app stays silent
  server(NS + 'ServerCategorySelectChoices', choices);
  machine.actions.kipChooseCategory(0);
  take();
  server(NS + 'ServerStopCategorySelectOverride');
  assert.deepEqual(take(), []);
  assert.equal(machine.view.screen, 'kip-category');
});

test('power play choice and the default when none is made', () => {
  const { machine, server, take } = setup();
  const phase = {
    PowerPlays: [5, 4, 7].map((type, i) => ({ DisplayIndex: i, PowerType: type, PowerTarget: 2, PowerPlayTargets: [1], New: false, TargetCount: 1 })),
    PowerPlayPlayers: PLAYERS, RoundType: 1,
  };
  server(NS + 'ServerBeginPowerPlayPhase', phase);
  assert.deepEqual(machine.view.data.powers.map((p) => p.type), [5, 4, 7]);
  machine.actions.kipPowerPlay(1, [0]);
  assert.deepEqual(take(), [], 'slot 0 is not a valid target');
  machine.actions.kipPowerPlay(1, [1]);
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientPowerPlayChoice', PowerPlaySlotIndex: 1, TargetSlotIndex: [1] }]);
  server(NS + 'ServerRequestPowerPlayChoice');
  assert.deepEqual(take(), []);

  server(NS + 'ServerBeginPowerPlayPhase', phase);
  server(NS + 'ServerRequestPowerPlayChoice');
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientPowerPlayChoice', PowerPlaySlotIndex: -1, TargetSlotIndex: [] }]);
  assert.equal(machine.view.data.sent, true);
});

test('trivia answer has the fields of the real app, in its order', () => {
  const { machine, server, take, clock } = setup();
  server(NS + 'ServerBeginTriviaAnsweringPhase', TRIVIA);
  assert.equal(machine.view.screen, 'kip-trivia');
  clock.advance(800);
  machine.actions.kipTriviaAnswer(3, { bombs: 0, wrong: 0, iceTotal: 0, ice: [0, 0, 0, 0], gloopTotal: 0, gloop: [0, 0, 0, 0] });
  machine.actions.kipTriviaAnswer(1, {});
  const out = take();
  assert.equal(out.length, 1);
  assert.equal(JSON.stringify(out[0]), JSON.stringify({
    TypeString: NS + 'ClientTriviaAnswer', ChosenAnswerDisplayIndex: 3, AnswerTime: 0.8, NumBombsExploded: 0,
    PaintCleared: false, IceCleared: false, NumWrongAnswers: 0, TotalPaintLayersPerAnswer: 0,
    PaintLayersClearedAnswer0: 0, PaintLayersClearedAnswer1: 0, PaintLayersClearedAnswer2: 0, PaintLayersClearedAnswer3: 0,
    TotalIceLayersPerAnswer: 0, IceLayersClearedAnswer0: 0, IceLayersClearedAnswer1: 0, IceLayersClearedAnswer2: 0, IceLayersClearedAnswer3: 0,
  }));
  server('ClientHoldingScreenCommandMessage', holding());
  assert.deepEqual([machine.view.screen, machine.view.variant], ['holding', 'look-at-tv']);
  clock.advance(60000);
  assert.deepEqual(take(), [], 'a closed question does not time out');
});

test('trivia obstacles are reported; a pause stops the clock; silence times out', () => {
  const { machine, server, take, clock } = setup();
  server(NS + 'ServerBeginTriviaAnsweringPhase', { ...TRIVIA, PowerPlays: [{ PowerType: 11, Count: 1, Culprits: [1] }] });
  assert.deepEqual(machine.view.data.obstacles, { ice: 5, gloop: 0, bombs: 6, nibblers: 0 });
  clock.advance(2000);
  server('ClientQuizCommandMessage', { action: 29, time: 0 });
  assert.equal(machine.paused, true);
  clock.advance(30000);
  assert.deepEqual(take(), []);
  server('ClientQuizCommandMessage', { action: 30, time: 0 });
  clock.advance(1000);
  machine.actions.kipTriviaAnswer(0, { bombs: 2, wrong: 0, iceTotal: 3, ice: [3, 3, 3, 3], gloopTotal: 0, gloop: [0, 0, 0, 0] });
  const [a] = take();
  assert.equal(a.AnswerTime, 3);
  assert.deepEqual([a.NumBombsExploded, a.IceCleared, a.TotalIceLayersPerAnswer, a.IceLayersClearedAnswer2, a.PaintCleared], [2, true, 3, 3, false]);

  server(NS + 'ServerBeginTriviaAnsweringPhase', TRIVIA);
  machine.actions.kipTriviaStats({ wrong: 2 });
  clock.advance(15000 + GRACE_MS + 1);
  const [t] = take();
  assert.deepEqual([t.ChosenAnswerDisplayIndex, t.AnswerTime, t.NumWrongAnswers], [-1, 15, 2]);
  assert.equal(machine.view.screen, 'holding');
});

test('linking, sorting and guesstimate answers', () => {
  const { machine, server, take } = setup();
  const link = (side, n, dir) => ({ DisplayText: `${side}${n}`, AnswerID: `LNK1_Answer${side}0${n}`, MatchIndex: n, Direction: dir });
  server(NS + 'ServerBeginLinkingAnsweringPhase', {
    QuestionID: 'LNK1', QuestionText: 'Match', QuestionDuration: 40,
    LinkingAnswers: [link('A', 1, 1), link('B', 2, 2), link('A', 2, 1), link('B', 1, 2)],
  });
  assert.deepEqual(machine.view.data.left.map((x) => x.text), ['A1', 'A2']);
  machine.actions.kipLinkAttempt('LNK1_AnswerA01', 'LNK1_AnswerB02', false);
  machine.actions.kipLinkAttempt('LNK1_AnswerA01', 'LNK1_AnswerB01', true);
  server(NS + 'ServerRequestLinkingAnswer');
  machine.actions.kipLinkDone();
  assert.deepEqual(take(), [
    { TypeString: NS + 'ClientChallengeIntermediateAnswer', Correct: false },
    { TypeString: NS + 'ClientChallengeIntermediateAnswer', Correct: true },
    {
      TypeString: NS + 'ClientLinkingAnswer', ClientLinkingCorrectAnswerCount: 1,
      ClientAnswers: [
        { FromID: 'LNK1_AnswerA01', ToID: 'LNK1_AnswerB02', Correct: false },
        { FromID: 'LNK1_AnswerA01', ToID: 'LNK1_AnswerB01', Correct: true },
      ],
    },
  ]);

  server(NS + 'ServerBeginSortingAnsweringPhase', {
    QuestionID: 'S1', QuestionText: 'Sort', LeftBucketLabel: 'L', LeftBucketID: 'bl', RightBucketLabel: 'R', RightBucketID: 'br', QuestionDuration: 30,
    SortingAnswers: [{ DisplayText: 'x', AnswerID: 'a1', AnswerDirection: 1 }, { DisplayText: 'y', AnswerID: 'a2', AnswerDirection: 2 }],
  });
  assert.deepEqual(machine.view.data.items.map((i) => i.left), [true, false]);
  machine.actions.kipSortAttempt('a1', 'bl', true);
  machine.actions.kipSortAttempt('a1', 'br', false);
  machine.actions.kipSortDone();
  assert.deepEqual(take().at(-1), {
    TypeString: NS + 'ClientSortingAnswer', ClientSortingCorrectAnswerCount: 1, SortingAnswers: [{ AnswerID: 'a1', AnswerBucketID: 'bl', Correct: true }],
  });

  server(NS + 'ServerBeginGuesstimateAnsweringPhase', {
    QuestionID: 'G1', QuestionText: 'How many?', QuestionDuration: 20, MinimumValue: 0, MaximumValue: 500, CorrectValue: 330, Interval: 10, Unit: 'm', GUQData: '', ResourceMap: [],
  });
  assert.equal(machine.view.data.value, 250);
  machine.actions.kipGuess(330);
  server(NS + 'ServerRequestGuesstimateAnswer');
  machine.actions.kipGuessConfirm(100);
  assert.deepEqual(take(), [{ TypeString: NS + 'ClientGuesstimateAnswer', ClientGuesstimateAnswerValue: 330 }]);
});

test('helpers', () => {
  assert.deepEqual(obstaclesOf([{ PowerType: 7, Count: 2 }, { PowerType: 12, Count: 1 }]), { ice: 0, gloop: 3, bombs: 0, nibblers: 8 });
  assert.deepEqual(obstaclesOf([{ PowerType: 4, Count: 2 }, { PowerType: 5, Count: 3 }]), { ice: 10, gloop: 0, bombs: 10, nibblers: 0 });
  assert.deepEqual(obstaclesOf(null), { ice: 0, gloop: 0, bombs: 0, nibblers: 0 });
  const sides = linkingSides([
    { DisplayText: 'a', AnswerID: 'L_AnswerA01', MatchIndex: 0, Direction: 0 }, { DisplayText: 'b', AnswerID: 'L_AnswerA02', MatchIndex: 0, Direction: 0 },
    { DisplayText: 'c', AnswerID: 'L_AnswerB02', MatchIndex: 0, Direction: 0 }, { DisplayText: 'd', AnswerID: 'L_AnswerB01', MatchIndex: 0, Direction: 0 },
  ]);
  assert.deepEqual([sides.left.map((x) => x.match), sides.right.map((x) => x.match)], [['01', '02'], ['02', '01']]);
  assert.equal(cssColour({ r: 255, g: 128, b: 0, a: 255 }), 'rgb(255, 128, 0)');
  assert.equal(cssColour(null), null);
  assert.equal(checkGameMessage({ TypeString: 'Nope' }), 'unknown type Nope');
  assert.deepEqual(build.endOfGameFactCount(63), { TypeString: NS + 'ClientEndOfGameFactCount', FactCount: 63 });
  assert.equal(pickTexts('ru-RU'), RU);
  assert.equal(pickTexts('de'), EN);
  assert.deepEqual(Object.keys(RU).sort(), Object.keys(EN).sort(), 'every text is translated');
  assert.equal(kt({ i18n: { locale: 'en-GB' } }, 'toGo', 3), '3 to go');
});

test('tint masks: red is the picture, green takes the colour', async () => {
  const { mixTint } = await import('../../../js/games/kip/art.js');
  // a spike pixel (fully tinted), an eye pixel (untinted white), the black body
  const px = mixTint(new Uint8ClampedArray([200, 255, 200, 255, 255, 0, 255, 255, 0, 0, 0, 255]), [1, 0.5, 0]);
  assert.deepEqual([...px], [200, 100, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
});

test('power play wheel: targets sit below the dome as in the app', async () => {
  const { targetLayout, wedgeGradient } = await import('../../../js/games/kip/screens/powerplay.js');
  const two = targetLayout(2);
  assert.equal(two.size, 480);
  assert.deepEqual(two.spots.map((s) => [Math.round(s.x), Math.round(s.y)]), [[-395, -126], [395, -126]]);
  const one = targetLayout(1);
  assert.deepEqual([Math.round(one.spots[0].x), Math.round(one.spots[0].y)], [0, -171]);
  // an edge between every two neighbours, mirrored around straight down
  const three = targetLayout(3);
  assert.ok(three.edges.some((e) => Math.abs(e - -three.edges.find((x) => x > 0)) < 1e-6));
  assert.match(wedgeGradient(three.edges), /^conic-gradient\(from 0deg, transparent 0deg 90deg, /);
});
