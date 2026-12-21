// Knowledge is Power screen state machine: turns game messages and player
// actions into views and outgoing messages. Same interface as
// games/thatsyou/machine.js, so game.js drives either one.

import { createEmitter } from '../../util/emitter.js';
import { nullLog } from '../../util/log.js';
import { build as base } from '../../net/messages.js';
import { createGameState, clampText, rosterJoined, rosterName, rosterLeft } from '../../game/state.js';
import {
  build, shortType, cssColour, ACTION, HOLDING, ROUND, POWER_PARTS, SORT_LEFT, IMG_PORTRAIT, NAME_MAX,
} from './messages.js';

// The console asks for an unfinished answer itself; this is only a safety net
// for the rounds where it does not (extra time after the question's duration).
export const GRACE_MS = 1500;
// Number of end-of-game facts reported when the build did not find the app's own.
export const DEFAULT_FACT_COUNT = 63;

const str = (v) => (typeof v === 'string' ? v : '');
const int = (v, d = 0) => (Number.isInteger(v) ? v : d);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const list = (v) => (Array.isArray(v) ? v : []);

export const ICE_TAPS_PER_PLAY = 5;
export const BOMB_STACK = Object.freeze([6, 2, 2, 1, 1]);
export const NIBBLER_STACK = Object.freeze([8, 4, 4, 2, 2]);

// Obstacle strength per answer from the PowerPlays of a trivia question.
export function obstaclesOf(powerPlays) {
  const out = { ice: 0, gloop: 0, bombs: 0, nibblers: 0 };
  for (const p of list(powerPlays)) {
    const count = Math.max(1, int(p && p.Count, 1));
    for (const part of POWER_PARTS[p && p.PowerType] || []) out[part] += count;
  }
  // Not on the wire: these are the app's own constants (PartyGameConstants and
  // PartyGameAbilitiesHelper in its code). Each further play of the same kind
  // adds the next value of its "stack".
  const stacked = (stack, plays) => stack.slice(0, plays).reduce((a, b) => a + b, 0);
  return {
    ice: ICE_TAPS_PER_PLAY * out.ice, // taps to break one answer free
    gloop: out.gloop, // layers to wipe off one answer
    bombs: stacked(BOMB_STACK, out.bombs),
    nibblers: stacked(NIBBLER_STACK, out.nibblers), // critters over the answers
  };
}

// Splits linking answers into the two sides and tells which pairs match.
export function linkingSides(answers) {
  const items = list(answers).map((a, i) => ({
    id: str(a && a.AnswerID) || `item-${i}`,
    text: str(a && a.DisplayText),
    match: int(a && a.MatchIndex, -1),
    direction: int(a && a.Direction, 0),
  }));
  const directions = [...new Set(items.map((x) => x.direction))];
  let left;
  let right;
  if (directions.length === 2) {
    const first = Math.min(...directions);
    left = items.filter((x) => x.direction === first);
    right = items.filter((x) => x.direction !== first);
  } else {
    const half = Math.ceil(items.length / 2);
    left = items.slice(0, half);
    right = items.slice(half);
  }
  // MatchIndex pairs the two sides; when it does not, fall back to the
  // trailing number of the answer IDs (LNK1_AnswerA01 with LNK1_AnswerB01).
  const usable = left.every((l) => l.match >= 0 && right.filter((r) => r.match === l.match).length === 1);
  if (!usable) {
    const key = (id) => (/(\d+)\D*$/.exec(id) || [])[1] || id;
    for (const x of [...left, ...right]) x.match = key(x.id);
  }
  return { left, right };
}

// deps: { clock, log, locale, profile, uploads, store, sendMsg, deviceFields, uuid, factCount }
export function createMachine(deps) {
  const { clock, log = nullLog, profile, uploads, store, sendMsg } = deps;
  const locale = deps.locale || 'en-US';
  const uuid = deps.uuid || (() => String(clock.now()));
  const factCount = deps.factCount || DEFAULT_FACT_COUNT;
  const em = createEmitter({ onError: (e) => log.error('listener: ' + (e && e.stack || e)) });

  const state = createGameState();
  state.tints = null; // { background, primary, secondary } as CSS colours
  let view = { screen: 'connect', variant: '', data: { state: 'noparams' }, seq: 0 };
  let paused = false;
  let commandViewThisConnection = false;
  let key = 0; // changes with every new phase so a screen can tell a new question from an update

  let avatars = new Map(); // id -> available
  let draft = null; // { name, avatarId, pendingId, confirmed }
  let phase = null; // the open answering phase, see open()

  // ---------------------------------------------------------------- output

  function setView(screen, variant, data, fromCommand = false) {
    view = { screen, variant: variant || '', data: data || {}, seq: view.seq + 1 };
    if (fromCommand) commandViewThisConnection = true;
    em.emit('view', view);
  }

  function holding(variant, data, fromCommand = false) {
    setView('holding', variant, { text: '', playerName: '', ...data }, fromCommand);
  }

  const changed = () => em.emit('state', state);

  // ---------------------------------------------------------------- phases

  // A phase is one thing the console waits for. Its clock stops while paused.
  function open(kind, durationSeconds, fields, onTimeout) {
    close();
    const now = clock.now();
    phase = {
      kind, key: ++key, startedAt: now, pausedAt: paused ? now : null, pausedTotal: 0,
      durationMs: durationSeconds > 0 ? durationSeconds * 1000 + GRACE_MS : 0,
      onTimeout, timer: null, sent: false, ...fields,
    };
    arm();
    return phase;
  }

  function elapsedMs() {
    if (!phase) return 0;
    const until = phase.pausedAt !== null ? phase.pausedAt : clock.now();
    return Math.max(0, until - phase.startedAt - phase.pausedTotal);
  }

  function arm() {
    if (!phase || !phase.durationMs || !phase.onTimeout || phase.pausedAt !== null) return;
    const mine = phase;
    phase.timer = clock.setTimeout(() => {
      mine.timer = null;
      if (phase === mine && !mine.sent) mine.onTimeout();
    }, Math.max(0, phase.durationMs - elapsedMs()));
  }

  function disarm() {
    if (phase && phase.timer !== null) {
      clock.clearTimeout(phase.timer);
      phase.timer = null;
    }
  }

  function close() {
    disarm();
    phase = null;
  }

  function setPaused(on) {
    if (paused === on) return;
    paused = on;
    if (phase) {
      if (on) {
        disarm();
        phase.pausedAt = clock.now();
      } else if (phase.pausedAt !== null) {
        phase.pausedTotal += clock.now() - phase.pausedAt;
        phase.pausedAt = null;
        arm();
      }
    }
    em.emit('overlays');
  }

  const inPhase = (kind) => !!phase && phase.kind === kind && view.screen === 'kip-' + kind;

  // ---------------------------------------------------------------- profile

  function avatarData() {
    return {
      avatars: [...avatars].map(([id, available]) => ({ id, available: available || id === draft.avatarId })),
      selected: draft.confirmed ? draft.avatarId : '',
      pending: draft.pendingId,
    };
  }

  function editProfile() {
    close();
    const saved = profile.saved();
    draft = { name: clampText(saved.name, NAME_MAX), avatarId: '', pendingId: '', confirmed: false };
    setView('name', '', { name: draft.name, isGuest: false, maxLength: NAME_MAX }, true);
  }

  const ensureDraft = () => draft || (draft = { name: '', avatarId: '', pendingId: '', confirmed: false });

  const profileActions = {
    profileName(name) {
      const n = clampText(String(name === undefined || name === null ? '' : name).trim(), NAME_MAX);
      if (!n) return;
      ensureDraft().name = n;
      setView('kip-avatar', '', avatarData());
    },
    kipPickAvatar(id) {
      const d = ensureDraft();
      if (view.screen !== 'kip-avatar' || !avatars.has(id) || d.pendingId) return;
      if (d.confirmed && d.avatarId === id) return;
      if (d.confirmed && d.avatarId) sendMsg(build.requestAvatar(uuid(), d.avatarId, false));
      d.confirmed = false;
      d.avatarId = '';
      d.pendingId = id;
      sendMsg(build.requestAvatar(uuid(), id, true));
      setView('kip-avatar', '', avatarData());
    },
    kipAvatarNext() {
      if (view.screen !== 'kip-avatar' || !draft || !draft.confirmed) return;
      setView('selfie', '', { facing: 'user' });
    },
    profileEdit(step) {
      const d = ensureDraft();
      if (step === 'name') setView('name', '', { name: d.name, isGuest: false, maxLength: NAME_MAX });
      else if (step === 'card') setView('kip-avatar', '', avatarData());
      else if (step === 'photo') setView('selfie', '', { facing: 'user' });
    },
    // The app sends the portrait, the profile and then the portrait again.
    profilePhoto({ jpeg } = {}) {
      const d = draft;
      if (!(jpeg instanceof Uint8Array) || jpeg.length === 0 || !d || !d.name || !d.confirmed) {
        log.warn('profile incomplete');
        return;
      }
      const up = uploads.image(jpeg, IMG_PORTRAIT);
      if (!up) return;
      sendMsg(build.playerProfile({ name: d.name, locale, avatarId: d.avatarId }));
      uploads.image(jpeg, IMG_PORTRAIT, up.guid);
      profile.saveProfile({ name: d.name, characterId: d.avatarId, isGuest: false, portraitId: up.guid, jpeg });
      state.profile = { name: d.name, characterId: d.avatarId, isGuest: false, portraitUrl: store.url(up.guid) };
      changed();
      setView('joined', '', { playerId: state.playerId, slotId: state.slotId });
    },
  };

  function onSession() {
    const s = profile.saved();
    let portraitUrl = null;
    if (s.profileDone && s.portrait && s.portraitId) portraitUrl = store.put(s.portraitId, s.portrait, { own: true });
    state.profile = { name: s.name, characterId: s.characterId, isGuest: false, portraitUrl };
    changed();
  }

  // ---------------------------------------------------------------- category

  function categoryData() {
    return { key: phase.key, header: phase.header, choices: phase.choices, selected: phase.selected };
  }

  function overrideData() {
    return { key: phase.key, category: phase.category, door: phase.door, pressed: phase.pressed };
  }

  // ---------------------------------------------------------------- power plays

  function powerData() {
    return { key: phase.key, powers: phase.powers, players: phase.players, sent: phase.sent };
  }

  function sendPower(slot, targets) {
    phase.sent = true;
    disarm();
    sendMsg(build.powerPlayChoice(slot, targets));
  }

  // ---------------------------------------------------------------- answers

  function sendTrivia(index) {
    if (!phase || phase.sent) return;
    phase.sent = true;
    disarm();
    const seconds = index < 0 && phase.duration > 0 ? phase.duration : elapsedMs() / 1000;
    sendMsg(build.triviaAnswer(index, seconds, phase.stats));
  }

  function sendLinking() {
    if (!phase || phase.sent) return;
    phase.sent = true;
    disarm();
    sendMsg(build.linkingAnswer(phase.attempts));
  }

  function sendSorting() {
    if (!phase || phase.sent) return;
    phase.sent = true;
    disarm();
    sendMsg(build.sortingAnswer(phase.sorted));
  }

  function sendGuess() {
    if (!phase || phase.sent) return;
    phase.sent = true;
    disarm();
    sendMsg(build.guesstimateAnswer(phase.value));
  }

  const playActions = {
    kipChooseCategory(index) {
      if (!inPhase('category') || phase.step !== 'choose' || phase.selected !== null) return;
      if (!phase.choices.some((c) => c.index === index)) return;
      phase.selected = index;
      sendMsg(build.categoryChoice(index));
      setView('kip-category', 'choose', categoryData());
    },
    kipOverride() {
      if (!inPhase('category') || phase.step !== 'override' || phase.pressed) return;
      phase.pressed = true;
      sendMsg(build.categoryOverride(elapsedMs() / 1000));
      setView('kip-category', 'override', overrideData());
    },
    kipPowerPlay(slot, targets) {
      if (!inPhase('powerplay') || phase.sent) return;
      const power = phase.powers.find((p) => p.slot === slot);
      if (!power) return;
      const wanted = list(targets).filter((t) => power.targets.includes(t));
      if (!wanted.length) return;
      sendPower(slot, wanted);
      setView('kip-powerplay', '', powerData());
    },
    kipTriviaStats(stats) {
      if (inPhase('trivia') && !phase.sent && stats && typeof stats === 'object') phase.stats = { ...stats };
    },
    kipTriviaAnswer(index, stats) {
      if (!inPhase('trivia') || phase.sent) return;
      if (!phase.answers.some((a) => a.index === index)) return;
      if (stats && typeof stats === 'object') phase.stats = { ...stats };
      sendTrivia(index);
    },
    kipLinkAttempt(from, to, correct) {
      if (!inPhase('linking') || phase.sent) return;
      phase.attempts.push({ from, to, correct: !!correct });
      sendMsg(build.intermediateAnswer(correct));
    },
    kipLinkDone() {
      if (inPhase('linking')) sendLinking();
    },
    kipSortAttempt(id, bucket, correct) {
      if (!inPhase('sorting') || phase.sent || phase.sorted.some((s) => s.id === id)) return;
      phase.sorted.push({ id, bucket, correct: !!correct });
      sendMsg(build.intermediateAnswer(correct));
    },
    kipSortDone() {
      if (inPhase('sorting')) sendSorting();
    },
    kipGuess(value) {
      if (inPhase('guesstimate') && !phase.sent && Number.isFinite(value)) phase.value = value;
    },
    kipGuessConfirm(value) {
      if (!inPhase('guesstimate') || phase.sent) return;
      if (Number.isFinite(value)) phase.value = value;
      sendGuess();
      setView('kip-guesstimate', '', { ...view.data, sent: true });
    },
    continuePressed() {
      if (view.screen !== 'continue' || view.variant !== 'continue') return;
      sendMsg(base.continuePressed());
      holding('general');
    },
    startPressed() {
      if (view.screen !== 'continue' || view.variant !== 'start') return;
      sendMsg(base.startGameButtonPressed());
      holding('general');
    },
  };

  // ---------------------------------------------------------------- commands

  function command(m) {
    switch (m.action) {
      case ACTION.EditProfile: editProfile(); return;
      case ACTION.ContinueButton: close(); setView('continue', 'continue', {}, true); return;
      case ACTION.StartGameButtonPrompt: close(); setView('continue', 'start', {}, true); return;
      case ACTION.EndOfGameMessage:
        close();
        state.phase = 'lobby';
        changed();
        setView('joined', '', { playerId: state.playerId, slotId: state.slotId }, true);
        return;
      case ACTION.Idle: close(); holding('general', {}, true); return;
      case ACTION.Pause: setPaused(true); return;
      case ACTION.Unpause: setPaused(false); return;
      default: log.debug('command ' + m.action + ' ignored');
    }
  }

  const PROFILE_SCREENS = ['name', 'kip-avatar', 'selfie', 'continue'];

  function holdingCommand(m) {
    const type = m.HoldingScreenType;
    // "Waiting for new joiners" must not pull a player out of the profile screens.
    if (type === HOLDING.WAITING_FOR_NEW_JOINERS && PROFILE_SCREENS.includes(view.screen)) return;
    close();
    const text = str(m.HoldingScreenText).split('\\n').join('\n');
    if (type === HOLDING.GET_READY) holding('get-ready', { text }, true);
    else if (type === HOLDING.LOOK_AT_TV && !text) holding('look-at-tv', {}, true);
    else if (type === HOLDING.REJOIN) holding('rejoin', {}, true);
    else if (type === HOLDING.BLANK) holding('wait', {}, true);
    else if (text) holding('custom', { text }, true);
    else holding('general', {}, true);
  }

  function setTints(m) {
    const t = { background: cssColour(m.BackgroundTint), primary: cssColour(m.PrimaryTint), secondary: cssColour(m.SecondaryTint) };
    const unset = (c) => !c || c === 'rgb(0, 0, 0)';
    state.tints = unset(t.background) && unset(t.primary) && unset(t.secondary) ? null : t;
    changed();
  }

  function players(m) {
    return list(m.PowerPlayPlayers).map((p) => ({
      slot: int(p && p.SlotIndex, -1), name: str(p && p.Name), imageGuid: str(p && p.ImageGUID), self: !!(p && p.Self),
    }));
  }

  function handle(m) {
    switch (shortType(m.TypeString)) {
      case 'ClientQuizCommandMessage': command(m); return true;
      case 'ClientHoldingScreenCommandMessage': holdingCommand(m); return true;

      case 'ServerAvatarStatusMessage':
        avatars.set(m.AvatarID, !!m.Available);
        if (view.screen === 'kip-avatar') setView('kip-avatar', '', avatarData());
        return true;
      case 'ServerAvatarRequestResponseMessage': {
        const d = ensureDraft();
        if (d.pendingId !== m.AvatarID) return true;
        d.pendingId = '';
        d.confirmed = !!m.Available;
        d.avatarId = m.Available ? m.AvatarID : '';
        if (!m.Available) avatars.set(m.AvatarID, false);
        if (view.screen === 'kip-avatar') setView('kip-avatar', '', avatarData());
        return true;
      }
      case 'ServerAssignColourMessage': state.colour = cssColour(m.Colour); changed(); return true;
      case 'ServerColourMessage': setTints(m); return true;

      case 'ServerCategorySelectChoices':
        setTints(m);
        open('category', 0, {
          step: 'choose', header: str(m.HeaderText), selected: null,
          choices: list(m.CategoryChoices).map((c, i) => ({
            index: i, text: str(c && c.DisplayText), colour: cssColour(c && c.Colour), door: int(c && c.DoorIndex, i),
          })),
        });
        setView('kip-category', 'choose', categoryData(), true);
        return true;
      case 'ServerRequestCategorySelectChoice':
        if (phase && phase.kind === 'category' && phase.selected === null) {
          phase.selected = -1;
          sendMsg(build.categoryChoice(-1));
        } else if (!phase || phase.kind !== 'category') {
          sendMsg(build.categoryChoice(-1));
        }
        return true;
      case 'ServerBeginCategorySelectOverride':
        open('category', 0, { step: 'override', category: str(m.InitialCategorySelectChoice), door: int(m.DoorIndex, -1), pressed: false });
        setView('kip-category', 'override', overrideData(), true);
        return true;
      case 'ServerStopCategorySelectOverride': {
        // The app answers only when it was offered the power pick this round.
        if (!phase || phase.kind !== 'category' || phase.step !== 'override') return true;
        sendMsg(build.stopOverrideResponse(phase.pressed));
        close();
        holding('look-at-tv', {}, true);
        return true;
      }
      case 'ServerCategorySelectOverrideSuccess': return true;

      case 'ServerBeginPowerPlayPhase': {
        const powers = list(m.PowerPlays).map((p) => ({
          slot: int(p && p.DisplayIndex, -1), type: int(p && p.PowerType, -1), isNew: !!(p && p.New),
          targets: list(p && p.PowerPlayTargets).filter(Number.isInteger), targetCount: int(p && p.TargetCount, 1),
        })).filter((p) => p.slot >= 0 && p.type > 0);
        open('powerplay', 0, { powers, players: players(m) });
        setView('kip-powerplay', '', powerData(), true);
        return true;
      }
      case 'ServerRequestPowerPlayChoice':
        if (!phase || phase.kind !== 'powerplay') sendMsg(build.powerPlayChoice(-1, []));
        else if (!phase.sent) {
          sendPower(-1, []);
          setView('kip-powerplay', '', powerData());
        }
        return true;

      case 'ServerBeginTriviaAnsweringPhase': {
        const duration = num(m.QuestionDuration);
        const answers = list(m.Answers).map((a) => ({
          index: int(a && a.DisplayIndex, -1), text: str(a && a.DisplayText), correct: !!(a && a.IsCorrect),
        })).filter((a) => a.index >= 0);
        open('trivia', duration, { duration, answers, stats: {} }, () => {
          sendTrivia(-1);
          holding('look-at-tv');
        });
        setView('kip-trivia', '', {
          key: phase.key, question: str(m.QuestionText), duration, answers,
          finals: m.RoundType === ROUND.FinalRound, obstacles: obstaclesOf(m.PowerPlays),
        }, true);
        return true;
      }

      case 'ServerBeginLinkingAnsweringPhase': {
        const duration = num(m.QuestionDuration);
        open('linking', duration, { attempts: [] }, () => { sendLinking(); holding('look-at-tv'); });
        setView('kip-linking', '', { key: phase.key, question: str(m.QuestionText), duration, ...linkingSides(m.LinkingAnswers) }, true);
        return true;
      }
      case 'ServerRequestLinkingAnswer':
        if (phase && phase.kind === 'linking') sendLinking();
        else sendMsg(build.linkingAnswer([]));
        return true;

      case 'ServerBeginSortingAnsweringPhase': {
        const duration = num(m.QuestionDuration);
        open('sorting', duration, { sorted: [] }, () => { sendSorting(); holding('look-at-tv'); });
        setView('kip-sorting', '', {
          key: phase.key, question: str(m.QuestionText), duration,
          left: { id: str(m.LeftBucketID), label: str(m.LeftBucketLabel) },
          right: { id: str(m.RightBucketID), label: str(m.RightBucketLabel) },
          items: list(m.SortingAnswers).map((a, i) => ({
            id: str(a && a.AnswerID) || `item-${i}`, text: str(a && a.DisplayText), left: !!a && a.AnswerDirection === SORT_LEFT,
          })),
        }, true);
        return true;
      }
      case 'ServerRequestSortingAnswer':
        if (phase && phase.kind === 'sorting') sendSorting();
        else sendMsg(build.sortingAnswer([]));
        return true;

      case 'ServerBeginGuesstimateAnsweringPhase': {
        const duration = num(m.QuestionDuration);
        const min = Math.min(m.MinimumValue, m.MaximumValue);
        const max = Math.max(m.MinimumValue, m.MaximumValue);
        const step = num(m.Interval) > 0 ? m.Interval : 1;
        const start = min + Math.round((max - min) / 2 / step) * step;
        open('guesstimate', duration, { value: start }, () => { sendGuess(); holding('look-at-tv'); });
        setView('kip-guesstimate', '', {
          key: phase.key, question: str(m.QuestionText), duration, min, max, step, unit: str(m.Unit), value: start, sent: false,
        }, true);
        return true;
      }
      case 'ServerRequestGuesstimateAnswer':
        if (phase && phase.kind === 'guesstimate') sendGuess();
        return true;

      case 'ServerRequestEndOfGameFactCount':
        sendMsg(build.endOfGameFactCount(factCount));
        return true;
      case 'ClientEndOfGameFactCommandMessage':
        close();
        setView('kip-fact', '', { number: Math.abs(int(m.FactNumber)) }, true);
        return true;

      case 'ClientGameIDMessage':
        if (m.GameID[0] === '2') state.phase = 'game';
        else if (m.GameID[0] === '1') state.phase = 'lobby';
        state.gameId = m.GameID;
        changed();
        return true;
      case 'RejoiningClientOwnProfileMessage': {
        const url = m.PortraitGUID ? store.url(m.PortraitGUID) : null;
        state.profile = {
          ...state.profile, name: str(m.Name) || state.profile.name, characterId: str(m.AvatarID) || state.profile.characterId,
          portraitUrl: url || state.profile.portraitUrl,
        };
        changed();
        holding('rejoin', {}, true);
        return true;
      }
      case 'PlayerJoinedMessage': rosterJoined(state, m); changed(); return true;
      case 'PlayerNameQuizStateMessage': rosterName(state, m); changed(); return true;
      case 'PlayerLeftMessage': rosterLeft(state, m); changed(); return true;
      case 'JoinResponseMessage': return true;
      default: return false;
    }
  }

  // ---------------------------------------------------------------- connection hooks

  function onAssigned(m, first) {
    state.playerId = m.PlayerID;
    state.slotId = m.SlotID;
    state.connected = true;
    if (state.phase === 'none') state.phase = 'lobby';
    profile.setPlayerId(m.PlayerID);
    changed();
    sendMsg(build.requestAvatarStatus());
    sendMsg(base.deviceInfo(deps.deviceFields()));
    if (first && !commandViewThisConnection) setView('joined', '', { playerId: m.PlayerID, slotId: m.SlotID });
  }

  function newConnection() {
    commandViewThisConnection = false;
    avatars = new Map();
  }

  function setConnected(on) {
    if (state.connected === on) return;
    state.connected = on;
    changed();
  }

  function toConnect(connectState) {
    setPaused(false);
    close();
    draft = null;
    state.connected = false;
    state.tints = null;
    changed();
    setView('connect', '', { state: connectState });
  }

  return {
    get view() { return view; },
    get paused() { return paused; },
    state,
    on: (ev, fn) => em.on(ev, fn),
    handle,
    onSession,
    onAssigned,
    newConnection,
    setConnected,
    toConnect,
    showConnect: (connectState) => setView('connect', '', { state: connectState }),
    setDraftProvider() {},
    actions: { ...profileActions, ...playActions },
  };
}
