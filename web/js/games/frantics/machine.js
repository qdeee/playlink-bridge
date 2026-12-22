// Frantics screen state machine: the console's level switches, synchronised
// states and player records in, views and messages out. Same interface as
// the other games' machines (game.js drives it), plus the hooks the Frantics
// protocol calls: attach, onLevel, onState, onMessage, onPlayer.
//
// What the phone shows is chosen by the level state's UIState: values 0-21
// are screens every level shares (catalogue uiStates.common), values from 22
// are the level's own.

import { createEmitter } from '../../util/emitter.js';
import { nullLog } from '../../util/log.js';
import { clampText } from '../../game/state.js';
import { CATALOGUE } from './catalogue.js';

export const NAME_MAX = 12;

// State properties the controller screen draws from. The screen rebuilds its
// controls only when the ones that shape them change (see screens/play.js),
// so a held button stays held while the counters update.
const DRAWN = ['MustPressReady', 'GyroInputEnabled', 'ActionButtonInteractable', 'ActionLauncherInteractable',
  'ActionButtonDoAttract', 'GenericTimerEnabled', 'GenericTimerCooldown', 'SabotageCooldown', 'SabotagesDisabled', 'CoinsCount',
  'CrownsCount', 'CurrentRound', 'IsTutorial', 'UIState', 'AlivePlayerGUIDs', 'IngamePlayerGUIDs', 'ClaimedAvatars',
  // Auction, Final
  'Bid', 'Boosts', 'MoneyForBidding', 'SelectedStand',
  // Trappy
  'FieldsSizeX', 'FieldsSizeY', 'TrapCount', 'TrapToPlace', 'PlayersPosition', 'BallonPosition',
  'ObstaclesPosition', 'SpikesPosition',
  // Hot, Rocket
  'UseProgressButton', 'ProgressButtonDuration', 'IsPlayersTurn',
  // Secret
  'MissionType', 'NextGameName', 'TargetPlayerGuid',
  // Walk
  'EnabledGamesIds', 'SelectedGameId', 'TacticalGameKey', 'OtherPlayerGuid'];

// The sabotages a knocked-out player may send in each level, as the app's
// rules list them (the item's number goes into SabotagePlayerChoiceMessage).
// 254 freeze ray, 12 hot sauce (steering turned round), 14 bottle rocket,
// 100 heat-seeking missile, 140 earthquake. Levels not listed have none.
export const SABOTAGES = Object.freeze({
  Bike: [254], Bouncy: [254, 12, 100], Final: [140], Flap: [254, 14], Ice: [254, 14, 12], Jog: [254, 12, 14],
  Lock: [254, 12], Trappy: [254, 12],
});
export const NO_SABOTAGE = 255;

// Which sabotage the phone offers: the app picks one of the level's by
// chance, the first one in a tutorial.
export function pickSabotage(level, isTutorial, random = Math.random) {
  const list = SABOTAGES[level];
  if (!list) return NO_SABOTAGE;
  return list[isTutorial ? 0 : Math.min(list.length - 1, Math.floor(random() * list.length))];
}

// The animals a player can be, by avatar id (the app's order).
export const ANIMALS = Object.freeze(['chicken', 'elephant', 'elk', 'baboon', 'cow', 'hound', 'crocodile', 'giraffe',
  'horse', 'pig', 'platypus', 'rhino']);

// Levels where choosing a player hands them something instead of a sabotage.
const GIFTS = Object.freeze({ Hot: 'GiftPartRequestMessage', Rocket: 'RocketPartGiftMessage' });

// The mini-games by the number the console gives their level (seen on the
// wire for 1, 10, 12, 13, 17 and 21; the rest follow the app's list).
export const LEVELS = Object.freeze(['', 'Cust', 'Auction', 'AuctionBC', 'Kings', 'Chair', 'Heavy', 'Hot', 'Psycho',
  'Flap', 'Jog', 'Trappy', 'Bouncy', 'Walk', 'Prison', 'Secret', 'Ice', 'Chu', 'Lock', 'Rocket', 'Bike', 'Final',
  'Pass']);
// Game modes of LoadSceneMessage.
export const MODE = Object.freeze({ tutorial: 1, normal: 2 });
// Games the app's list marks as having no practice round.
export const NO_PRACTICE = Object.freeze(['Cust', 'Auction', 'AuctionBC', 'Walk', 'Secret']);

// The UIState's name: "LOOK_AT_TV", "CUSTOMIZE_AVATAR", ...
export function uiName(level, value) {
  if (!Number.isInteger(value)) return '';
  if (value < 22) return CATALOGUE.uiStates.common[value] || '';
  const own = CATALOGUE.uiStates[level];
  return (own && own[value]) || 'LEVEL_' + value;
}

// deps: { clock, log, profile, store, shrinkPhoto(jpeg) -> Promise<Uint8Array> }
export function createMachine(deps) {
  const { log = nullLog, profile, store } = deps;
  const shrink = deps.shrinkPhoto || ((jpeg) => Promise.resolve(jpeg));
  const em = createEmitter({ onError: (e) => log.error('listener: ' + (e && e.stack || e)) });

  const state = {
    connected: false,
    level: '',
    ui: '', // UIState name
    level_state: {}, // the current level's synchronised state
    players: [], // [{ guid, name, avatarId, colorId, isAI, photoUrl, me }]
    me: '',
  };
  let view = { screen: 'connect', variant: '', data: { state: 'noparams' }, seq: 0 };
  let link = null; // { sendLevel, uid } from the protocol
  let draft = null; // { name } while the profile is being made
  let sentProfile = false; // this connection
  let ownUi = ''; // Secret: the step of the fox's call the phone is at by itself

  function setView(screen, variant, data) {
    view = { screen, variant: variant || '', data: data || {}, seq: view.seq + 1 };
    em.emit('view', view);
  }

  const changed = () => em.emit('state', state);

  function playData() {
    return { level: state.level, ui: state.ui, state: state.level_state, players: state.players, me: state.me };
  }

  // Picks the view for the current level and UIState.
  function show() {
    if (!state.level) return;
    if (state.ui === 'CUSTOMIZE_AVATAR' && !sentProfile) {
      if (!draft) {
        const saved = profile.saved();
        draft = { name: clampText(saved.name || '', NAME_MAX) };
        setView('name', '', { name: draft.name, isGuest: false, maxLength: NAME_MAX });
      } else if (draft.jpeg) {
        setView('fr-play', 'CHOOSE_ANIMAL', playData()); // taken animals changed
      }
      return; // the name, selfie and animal screens run their own course
    }
    setView('fr-play', state.ui, playData());
  }

  // ---------------------------------------------------------------- protocol hooks

  function attach(l) {
    link = l;
    state.me = l.uid;
  }

  function onLevel(name) {
    state.level = name;
    state.level_state = {};
    state.ui = '';
    ownUi = '';
    changed();
    setView('fr-play', 'LOOK_AT_TV', playData());
  }

  function onState(level, s, changedProps) {
    if (level !== state.level) return;
    state.level_state = s;
    if (changedProps.includes('UIState')) ownUi = '';
    const ui = ownUi || uiName(level, s.UIState);
    const uiChanged = ui !== state.ui;
    state.ui = ui;
    changed();
    // Redraw only for what the controller shows, so a held button stays held.
    if (uiChanged || (view.screen === 'fr-play' && changedProps.some((p) => DRAWN.includes(p)))) show();
  }

  function onMessage(level, name, fields) {
    const vibrate = (pattern) => {
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(pattern);
    };
    if (name === 'VibrateMessage') return vibrate(200);
    // Lock, Psycho: the bomb is about to go off. Chair: your shot went.
    if (name === 'LockBombWarningMessage' || name === 'PsychoBombWarningMessage') return vibrate([120, 60, 120, 60, 120]);
    if (name === 'ChairNotifyShootingMessage') return vibrate(60);
    log.debug(level + ': ' + name);
  }

  function onPlayer(p) {
    const others = state.players.filter((x) => x.guid !== p.guid);
    if (p.deleted) {
      state.players = others;
      changed();
      return;
    }
    const old = state.players.find((x) => x.guid === p.guid);
    let photoUrl = old ? old.photoUrl : null;
    if (p.photo && p.photo.length) photoUrl = store.put('fr-player-' + p.guid, p.photo);
    state.players = [...others, {
      guid: p.guid, name: p.name, avatarId: p.avatarId, colorId: p.colorId, isAI: p.isAI, photoUrl, me: p.guid === state.me,
    }];
    changed();
    if (view.screen === 'fr-play') setView('fr-play', view.variant === 'CHOOSE_ANIMAL' ? view.variant : state.ui, playData());
  }

  // ---------------------------------------------------------------- actions

  const send = (name, values, unreliable) => !!link && link.sendLevel(name, values, unreliable);

  const actions = {
    profileName(name) {
      const n = clampText(String(name == null ? '' : name).trim(), NAME_MAX);
      if (!n) return;
      draft = { name: n };
      setView('selfie', '', { facing: 'user', announce: true });
    },
    profileEdit(step) {
      if (step === 'name') setView('name', '', { name: draft ? draft.name : '', isGuest: false, maxLength: NAME_MAX });
      else setView('selfie', '', { facing: 'user', announce: true });
    },
    photoTaken() {
      send('PhotoTakenMessage');
    },
    async profilePhoto({ jpeg } = {}) {
      if (!(jpeg instanceof Uint8Array) || !jpeg.length || !draft) return;
      draft.jpeg = await shrink(jpeg);
      // As in the app, the animal comes before the profile is confirmed:
      // the console has given one, and the player may take another.
      setView('fr-play', 'CHOOSE_ANIMAL', playData());
    },
    // Lobby: ask for another animal. The console answers through the
    // player's record and the state's list of taken animals.
    frAnimal(id) {
      if (Number.isInteger(id) && id >= 0 && id < ANIMALS.length) send('SelectAvatarMessage', { AvatarId: id });
    },
    // Lobby: the profile is confirmed; the name and photo go to the console.
    frProfileDone() {
      if (!draft || !draft.jpeg || sentProfile) return;
      send('AvatarDataMessage', { PhotoData: draft.jpeg, Name: draft.name });
      profile.saveProfile({ name: draft.name, characterId: '', isGuest: false, portraitId: '', jpeg: draft.jpeg });
      sentProfile = true;
      if (state.ui) show();
      else setView('fr-play', 'LOOK_AT_TV', playData());
    },
    // Lobby: one shake of the phone (or a tap) against the box the avatar sits in.
    frCustomize() { send('CustomizeAvatarMessage'); },
    frEverybodyReady() { send('EverybodyReadyMessage'); },
    frReady() { send('ReadyToPlayMessage'); },
    frSkip() { send('SkipMessage'); },
    frButton(id, down) { send(down ? 'ButtonDownMessage' : 'ButtonUpMessage', { ButtonId: id }); },
    frSwipe(x, y) { send('SwipeMessage', { Swipe: { x, y } }); },
    frLaunch(x, y, launch) { send('LaunchMessage', { NormalisedSwipe: { x, y }, Launch: !!launch }); },
    frTilt(x, y, upsideDown) {
      send('GyroAxisMessage', { gravityX: x, gravityY: y, isDeviceUpsideDown: !!upsideDown }, true);
    },
    frCalibrated(id) { send('GyroCalibrationCompleteMessage', { ButtonId: id }); },
    // A player picked on the player choice screen. The app sends the pick
    // twice over: when a face is tapped (accepted false) and when the
    // accept button confirms it (accepted true). A sabotage only goes out
    // once accepted; Hot and Rocket hear of both, as a gift of a part.
    frChoose(guid, accepted, sabotage = NO_SABOTAGE) {
      const gift = GIFTS[state.level];
      if (gift) send(gift, { TargetPlayerGuid: guid, Accepted: !!accepted });
      else if (accepted) send('SabotagePlayerChoiceMessage', { TargetPlayerGUID: guid, SabotageType: sabotage });
    },
    // The wait before the next sabotage ran out on the phone.
    frSabotageReady() { send('SabotageCooldownCompleteMessage'); },
    // Chair: where to put the mine, 0..1 across the arena map from its
    // bottom-left corner; the console counts from the map's centre
    // (-0.5..0.5). The map is the app's whole drawing, 768 x 1024, of which
    // the arena fills the middle (see MAP_ASPECT in screens/play.js).
    frMinimap(x, y) { send('MinimapClickMessage', { ClickPosition: { x: x - 0.5, y: y - 0.5 } }); },
    // Auction, Final: coins offered for the item on a stand (counted from 0).
    frBid(value, stand) {
      const name = state.level === 'Final' ? 'Final.BidMessage' : 'BidMessage';
      send(name, { BidValue: Math.max(0, Math.round(value)), SelectedStand: stand });
    },
    // Trappy: a trap on a field of the grid, counted from its bottom-left
    // field (not yet seen on the wire).
    frTrap(x, y, type) { send('TrapPositionMessage', { x, y, TrapType: type || 0 }); },
    // Secret: the fox's phone call. answer: the ringing phone was picked up;
    // started / heard: the fox began and finished talking; read: the
    // message that follows was read.
    frSecret(step) {
      const name = {
        answer: 'AcceptedCallMessage', started: 'FoxPhoneCallStartedMessage', heard: 'FoxPhoneCallCompletedMessage',
        read: 'CallCompletedMessage',
      }[step];
      if (name) send(name);
      // The console only says that the fox rings. Talking, the message and
      // its end are steps the phone takes by itself.
      const next = { answer: 'FOX_TALK', heard: 'WAIT_FOR_READ_MESSAGE', read: 'LOOK_AT_TV' }[step];
      if (!next || state.level !== 'Secret') return;
      ownUi = next;
      state.ui = next;
      changed();
      show();
    },
    // Walk: the game picked from the list, and "ready" after the fox's tip.
    frPickGame(id, mode = MODE.normal) { send('LoadSceneMessage', { LevelId: id, Mode: mode }); },
    frWalkReady() { send('EmptyMessage'); },
  };

  return {
    get view() { return view; },
    get paused() { return false; },
    state,
    on: (ev, fn) => em.on(ev, fn),
    attach,
    onLevel,
    onState,
    onMessage,
    onPlayer,
    handle: () => false,
    onSession() {},
    onAssigned() {},
    newConnection() {
      sentProfile = false;
      draft = null;
      state.level = '';
      state.ui = '';
      state.level_state = {};
    },
    setConnected(on) {
      if (state.connected === on) return;
      state.connected = on;
      changed();
    },
    toConnect(connectState) {
      state.connected = false;
      changed();
      setView('connect', '', { state: connectState });
    },
    showConnect: (connectState) => setView('connect', '', { state: connectState }),
    setDraftProvider() {},
    actions,
  };
}
