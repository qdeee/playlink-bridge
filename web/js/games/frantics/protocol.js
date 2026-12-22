// The Frantics side of a connection (see js/net/wish.js for the shape a
// protocol has). The bridge carries UNET messages as binary transfers; this
// module joins the game, follows the console's level switches and turns
// messages into calls on the Frantics machine.
//
// Message numbers: a level's messages are its level id * 100 + their index
// in the catalogue (0-5 shared by every level). The console hands out level
// ids at run time, so the first level message after a switch tells which id
// the new level has.

import { CATALOGUE } from './catalogue.js';
import { LEVELS } from './machine.js';
import {
  TRANSFER, TYPE, frame, unframe, encodeFields, decodeFields, applyState,
  decodePlayerData, decodeScreen, encodeHello,
} from './wire.js';

export function stateClassOf(level) {
  return (CATALOGUE.levels[level] || []).find((n) => n.endsWith('ClientState')) || null;
}

// Index of a message name in a level, or -1.
export function indexIn(level, name) {
  const shared = CATALOGUE.shared.indexOf(name);
  if (shared >= 0) return shared;
  const own = (CATALOGUE.levels[level] || []).indexOf(name);
  return own >= 0 ? 6 + own : -1;
}

export function nameAt(level, index) {
  if (index < 6) return CATALOGUE.shared[index] || null;
  return (CATALOGUE.levels[level] || [])[index - 6] || null;
}

export function createFranticsProtocol(ctx) {
  const { machine, log, timing } = ctx;
  const levelIds = new Map(); // level name -> id, as learnt
  let level = null; // the level the console switched to
  let scenes = []; // what it has loaded, that level last
  let assigned = false;
  const states = new Map(); // level -> its synchronised state

  function send(type, payload, unreliable = false) {
    return ctx.sendContent(unreliable ? TRANSFER.unreliable : TRANSFER.reliable, frame(type, payload));
  }

  // Sends a message of the current level by its catalogue name.
  function sendLevel(name, values = {}, unreliable = false) {
    const id = levelIds.get(level);
    const index = indexIn(level, name);
    if (id === undefined || index < 0) {
      log.debug('cannot send ' + name + ' in ' + level);
      return false;
    }
    send(id * 100 + index, encodeFields(name, values), unreliable);
    return true;
  }

  function onJoined() {
    send(TYPE.ready);
    send(TYPE.hello, encodeHello(ctx.uid));
    ctx.connTimer(timing.assign, 'first screen from the console');
  }

  function onScreen(payload) {
    const { name, names, loading, echo } = decodeScreen(payload);
    scenes = names;
    send(TYPE.screenLoaded, echo);
    if (!name) return;
    const news = loading || name !== level; // otherwise only the list changed
    level = name;
    if (!assigned) {
      assigned = true;
      ctx.clearConnTimer();
      ctx.onAssigned();
    }
    if (news) machine.onLevel(name);
  }

  function onLevelMessage(type, payload) {
    const id = Math.floor(type / 100);
    let name = null;
    let owner = null;
    for (const [l, i] of levelIds) if (i === id) owner = l;
    // With two scenes loaded, the id seen in every session so far tells whose it is.
    if (!owner && scenes.length > 1 && scenes.includes(LEVELS[id])) {
      owner = LEVELS[id];
      levelIds.set(owner, id);
    }
    if (!owner && level && !levelIds.has(level)) {
      levelIds.set(level, id);
      owner = level;
      log.info('level ' + level + ' is ' + id);
    }
    if (!owner) {
      log.debug('message ' + type + ' of an unknown level');
      return;
    }
    name = nameAt(owner, type % 100);
    if (!name) {
      log.debug('message ' + type + ' not in ' + owner);
      return;
    }
    try {
      if (name === stateClassOf(owner)) {
        const s = states.get(owner) || {};
        states.set(owner, s);
        const changed = applyState(name, payload, s);
        machine.onState(owner, s, changed);
      } else {
        machine.onMessage(owner, name, decodeFields(name, payload));
      }
    } catch (e) {
      log.warn(name + ': ' + e.message);
    }
  }

  function onContent(tid, bytes) {
    const m = unframe(bytes);
    if (tid !== TRANSFER.reliable || !m) {
      log.debug('dropped a malformed message');
      return;
    }
    switch (m.type) {
      case TYPE.screen: onScreen(m.payload); return;
      case TYPE.screenGo: return;
      case TYPE.spawnFinished: return;
      case TYPE.playerData:
        try {
          machine.onPlayer(decodePlayerData(m.payload));
        } catch (e) {
          log.warn('player data: ' + e.message);
        }
        return;
      default:
        if (m.type >= 100 && m.type < 10000) onLevelMessage(m.type, m.payload);
        else log.debug('unhandled message ' + m.type);
    }
  }

  machine.attach({ sendLevel, uid: ctx.uid });

  return {
    onJoined,
    onMsg: () => {}, // Frantics sends no JSON
    onContent,
    get assigned() { return assigned; },
    leave: async () => {},
  };
}
