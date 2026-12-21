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

// State properties the controller screen draws from.
const DRAWN = ['MustPressReady', 'GyroInputEnabled', 'ActionButtonInteractable', 'UIState'];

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
    players: [], // [{ guid, name, avatarId, isAI, photoUrl, me }]
    me: '',
  };
  let view = { screen: 'connect', variant: '', data: { state: 'noparams' }, seq: 0 };
  let link = null; // { sendLevel, uid } from the protocol
  let draft = null; // { name } while the profile is being made
  let sentProfile = false; // this connection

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
      }
      return; // the name and selfie screens run their own course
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
    changed();
    setView('fr-play', 'LOOK_AT_TV', playData());
  }

  function onState(level, s, changedProps) {
    if (level !== state.level) return;
    state.level_state = s;
    const ui = uiName(level, s.UIState);
    const uiChanged = ui !== state.ui;
    state.ui = ui;
    changed();
    // Redraw only for what the controller shows, so a held button stays held.
    if (uiChanged || (view.screen === 'fr-play' && changedProps.some((p) => DRAWN.includes(p)))) show();
  }

  function onMessage(level, name, fields) {
    if (name === 'VibrateMessage') {
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(200);
      return;
    }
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
      guid: p.guid, name: p.name, avatarId: p.avatarId, isAI: p.isAI, photoUrl, me: p.guid === state.me,
    }];
    changed();
    if (view.screen === 'fr-play') setView('fr-play', state.ui, playData());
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
      const small = await shrink(jpeg);
      send('AvatarDataMessage', { PhotoData: small, Name: draft.name });
      profile.saveProfile({ name: draft.name, characterId: '', isGuest: false, portraitId: '', jpeg: small });
      sentProfile = true;
      show();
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
    frSabotage(guid, type) {
      send('SabotagePlayerChoiceMessage', { TargetPlayerGUID: guid, SabotageType: type });
    },
    frBid(value, stand) {
      const name = state.level === 'Final' ? 'Final.BidMessage' : 'BidMessage';
      send(name, { BidValue: value, SelectedStand: stand });
    },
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
