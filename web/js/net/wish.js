// The Wish Studios console protocol (That's You!, Knowledge is Power) as the
// game controller sees it: the handshake after the bridge joined, the
// console's housekeeping messages, and the goodbye. A game picks its
// protocol in its def.js; game.js knows protocols only through this shape:
//
//   createProtocol(ctx) -> {
//     onJoined()                the bridge reached the console
//     onMsg(m)                  a JSON message from the console
//     onContent(tid, bytes)     a binary transfer from the console
//     get assigned()            the console gave this phone a player slot
//     leave(link)               -> Promise, say goodbye before closing
//   }
//
// ctx: { machine, profile, resources, downloads, sendMsg, log, clock, uid,
//        timing, connTimer(ms, why), clearConnTimer(), endSession(reason, reconnect),
//        onAssigned(), interfaceVersion, checkMessage }

import { build, DISCONNECT } from './messages.js';

const DISCONNECT_POPUP = {
  [DISCONNECT.GameFull]: 'gamefull',
  [DISCONNECT.VersionDisparity]: 'version',
  [DISCONNECT.OnlyOnePlayer]: 'onlyone',
  [DISCONNECT.ConnectionNotAllowed]: 'notallowed',
};

export function createWishProtocol(ctx) {
  const { machine, profile, resources, downloads, log, clock, timing } = ctx;
  let gotVersion = false;
  let gotSession = false;
  let sessionId = 0;
  let requested = false;
  let assigned = false;
  let lastTouch = 0;

  function onJoined() {
    lastTouch = clock.now();
    ctx.connTimer(timing.handshake, 'InterfaceVersion/SessionState');
  }

  function maybeRequestId() {
    if (!gotVersion || !gotSession || requested) return;
    const restored = profile.applySession(sessionId);
    log.info('session ' + (restored ? 'restored' : 'new'));
    machine.onSession(restored);
    requested = true;
    ctx.sendMsg(build.clientRequestPlayerId(ctx.uid));
    ctx.connTimer(timing.assign, 'AssignPlayerIDAndSlotMessage');
  }

  function onMsg(m) {
    const why = ctx.checkMessage(m);
    if (why) {
      log.debug('dropped: ' + why);
      return;
    }
    const now = clock.now();
    if (now - lastTouch >= timing.touchJoinEvery) {
      lastTouch = now;
      profile.touchJoin();
    }
    switch (m.TypeString) {
      case 'InterfaceVersionMessage':
        if (gotVersion) return;
        if (m.InterfaceVersion !== ctx.interfaceVersion) {
          log.warn('interface version mismatch');
          ctx.endSession('version', false);
          return;
        }
        gotVersion = true;
        maybeRequestId();
        return;
      case 'SessionStateMessage':
        if (gotSession) return;
        gotSession = true;
        sessionId = m.SessionID;
        maybeRequestId();
        return;
      case 'AssignPlayerIDAndSlotMessage': {
        const first = !assigned;
        assigned = true;
        ctx.clearConnTimer();
        ctx.onAssigned();
        machine.onAssigned(m, first);
        return;
      }
      case 'DisconnectCommandMessage': {
        const code = Number.isInteger(m.Msg) ? m.Msg : 0;
        log.info('disconnect command ' + code);
        profile.setActive(false);
        if (code === DISCONNECT.ConnectionFailed) ctx.endSession('failed', true);
        else ctx.endSession(DISCONNECT_POPUP[code] || 'failed', false);
        return;
      }
      case 'ResourceRequirementsMessage':
        resources.onManifest(m);
        return;
      case 'ImageResourceContentTransferMessage':
      case 'PortraitThumbnailContentTransferMessage':
        downloads.header(m);
        return;
      default:
        if (!machine.handle(m)) log.debug('unhandled ' + m.TypeString);
    }
  }

  async function leave(link) {
    link.sendMsg(build.clientDisconnect());
    await link.drain(timing.leaveDrain);
  }

  return {
    onJoined,
    onMsg,
    onContent: (tid, data) => downloads.binary(tid, data),
    get assigned() { return assigned; },
    leave,
  };
}
