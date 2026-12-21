// Knowledge is Power message catalogue: constants, builders for phone -> game
// messages and a light validator for game -> phone messages. Field names and
// values come from the original app's message classes and from a capture of a
// real session (see docs/protocol.md).

export const INTERFACE_VERSION = 'KIP_2016-11-14-1222';

const NS = 'KnowledgeIsPower.';

export const ACTION = Object.freeze({
  Idle: 1, ContinueButton: 4, HoldingScreen: 5, StartGameButtonPrompt: 14, EndOfGameMessage: 15,
  Pause: 29, Unpause: 30, EditProfile: 31, EndOfGameFact: 32,
});

export const HOLDING = Object.freeze({
  NONE: 0, BLANK: 1, LOOK_AT_TV: 4, WAITING_FOR_NEW_JOINERS: 5, CUSTOM_MESSAGE: 6, REJOIN: 8, GET_READY: 9,
});

export const ROUND = Object.freeze({ Trivia: 1, Guesstimate: 2, Sorting: 3, Linking: 4, FinalRound: 5 });

export const POWER = Object.freeze({
  Bet: 1, Duel: 2, Buddyup: 3, Freeze: 4, Bomb: 5, Overload: 6, Paint: 7, Flashpoints: 8, Mask: 9,
  GloopFreeze: 10, FreezeBomb: 11, GloopNibblers: 12,
});

// Obstacles a power play puts on the victim's answers.
export const POWER_PARTS = Object.freeze({
  [POWER.Freeze]: ['ice'],
  [POWER.Bomb]: ['bombs'],
  [POWER.Overload]: ['nibblers'],
  [POWER.Paint]: ['gloop'],
  [POWER.GloopFreeze]: ['gloop', 'ice'],
  [POWER.FreezeBomb]: ['ice', 'bombs'],
  [POWER.GloopNibblers]: ['gloop', 'nibblers'],
});

export const SORT_LEFT = 1;
export const IMG_PORTRAIT = 2;
export const NAME_MAX = 8;

export const AVATAR_IDS = Object.freeze([
  'COWGIRL', 'GOFF', 'HOTDOGMAN', 'LOVER', 'MOUNTAINEER', 'SCIENTIST', 'SPACEMAN', 'MAGICIAN',
]);

const int = (v) => Math.trunc(Number(v)) || 0;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v) => (v === undefined || v === null ? '' : String(v));

export const build = {
  requestAvatarStatus: () => ({ TypeString: NS + 'ClientRequestAvatarStatusMessage' }),

  requestAvatar: (requestId, avatarId, request) => ({
    TypeString: NS + 'ClientRequestAvatarMessage', RequestID: str(requestId), AvatarID: str(avatarId), Request: !!request,
  }),

  playerProfile: ({ name, locale, avatarId }) => {
    const n = str(name);
    let upper;
    try { upper = n.toLocaleUpperCase(locale || undefined); } catch { upper = n.toUpperCase(); }
    return {
      TypeString: 'ClientPlayerProfileMessage',
      playerName: n,
      uppercasePlayerName: upper,
      deviceCultureName: str(locale),
      playerCardId: str(avatarId),
    };
  },

  categoryChoice: (index) => ({ TypeString: NS + 'ClientCategorySelectChoice', ChosenCategoryIndex: int(index) }),

  categoryOverride: (seconds) => ({ TypeString: NS + 'ClientCategorySelectOverride', DurationSeconds: num(seconds) }),

  stopOverrideResponse: (sent) => ({ TypeString: NS + 'ClientStopCategorySelectOverrideResponse', OverrideSent: !!sent }),

  powerPlayChoice: (slotIndex, targets) => ({
    TypeString: NS + 'ClientPowerPlayChoice',
    PowerPlaySlotIndex: int(slotIndex),
    TargetSlotIndex: (Array.isArray(targets) ? targets : []).map(int),
  }),

  // stats: { bombs, wrong, iceTotal, ice: [4], gloopTotal, gloop: [4] }
  triviaAnswer: (index, seconds, stats = {}) => {
    const ice = Array.isArray(stats.ice) ? stats.ice : [];
    const gloop = Array.isArray(stats.gloop) ? stats.gloop : [];
    const iceTotal = int(stats.iceTotal);
    const gloopTotal = int(stats.gloopTotal);
    const all = (list, total) => total > 0 && [0, 1, 2, 3].every((i) => int(list[i]) >= total);
    return {
      TypeString: NS + 'ClientTriviaAnswer',
      ChosenAnswerDisplayIndex: int(index),
      AnswerTime: num(seconds),
      NumBombsExploded: int(stats.bombs),
      PaintCleared: all(gloop, gloopTotal),
      IceCleared: all(ice, iceTotal),
      NumWrongAnswers: int(stats.wrong),
      TotalPaintLayersPerAnswer: gloopTotal,
      PaintLayersClearedAnswer0: int(gloop[0]),
      PaintLayersClearedAnswer1: int(gloop[1]),
      PaintLayersClearedAnswer2: int(gloop[2]),
      PaintLayersClearedAnswer3: int(gloop[3]),
      TotalIceLayersPerAnswer: iceTotal,
      IceLayersClearedAnswer0: int(ice[0]),
      IceLayersClearedAnswer1: int(ice[1]),
      IceLayersClearedAnswer2: int(ice[2]),
      IceLayersClearedAnswer3: int(ice[3]),
    };
  },

  bombsDetonated: (count) => ({ TypeString: NS + 'ClientBombsDetonated', NumberOfDetonations: int(count) }),

  intermediateAnswer: (correct) => ({ TypeString: NS + 'ClientChallengeIntermediateAnswer', Correct: !!correct }),

  // attempts: [{ from, to, correct }]
  linkingAnswer: (attempts) => ({
    TypeString: NS + 'ClientLinkingAnswer',
    ClientLinkingCorrectAnswerCount: attempts.filter((a) => a.correct).length,
    ClientAnswers: attempts.map((a) => ({ FromID: str(a.from), ToID: str(a.to), Correct: !!a.correct })),
  }),

  // sorted: [{ id, bucket, correct }]
  sortingAnswer: (sorted) => ({
    TypeString: NS + 'ClientSortingAnswer',
    ClientSortingCorrectAnswerCount: sorted.filter((a) => a.correct).length,
    SortingAnswers: sorted.map((a) => ({ AnswerID: str(a.id), AnswerBucketID: str(a.bucket), Correct: !!a.correct })),
  }),

  guesstimateAnswer: (value) => ({ TypeString: NS + 'ClientGuesstimateAnswer', ClientGuesstimateAnswerValue: num(value) }),

  endOfGameFactCount: (count) => ({ TypeString: NS + 'ClientEndOfGameFactCount', FactCount: int(count) }),
};

// ---------------------------------------------------------------- validators

const isInt = (v) => Number.isInteger(v);
const isStr = (v) => typeof v === 'string';
const isList = (v) => Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const question = (list) => (m) => (isStr(m.QuestionText) && isList(m[list]) ? null : list);

const RULES = {
  InterfaceVersionMessage: (m) => (isStr(m.InterfaceVersion) ? null : 'InterfaceVersion'),
  SessionStateMessage: (m) => (isInt(m.SessionID) ? null : 'SessionID'),
  AssignPlayerIDAndSlotMessage: (m) => (isInt(m.PlayerID) && isInt(m.SlotID) ? null : 'ids'),
  DisconnectCommandMessage: () => null,
  ResourceRequirementsMessage: () => null,
  ImageResourceContentTransferMessage: (m) => (isInt(m.TransferID) && isStr(m.ImageGUID) && m.ImageGUID ? null : 'transfer'),
  PlayerJoinedMessage: (m) => (isInt(m.CurrentPlayerID) && isInt(m.SlotID) ? null : 'ids'),
  PlayerNameQuizStateMessage: (m) => (isStr(m.PlayerName) && isInt(m.PlayerID) ? null : 'name'),
  PlayerLeftMessage: (m) => (isInt(m.PlayerID) ? null : 'PlayerID'),
  RejoiningClientOwnProfileMessage: () => null,
  ClientGameIDMessage: (m) => (isStr(m.GameID) ? null : 'GameID'),
  JoinResponseMessage: () => null,
  ClientQuizCommandMessage: (m) => (isInt(m.action) ? null : 'action'),
  ClientHoldingScreenCommandMessage: (m) => (isInt(m.HoldingScreenType) ? null : 'type'),
  ClientEndOfGameFactCommandMessage: (m) => (isInt(m.FactNumber) ? null : 'FactNumber'),

  [NS + 'ServerAvatarStatusMessage']: (m) => (isStr(m.AvatarID) && m.AvatarID ? null : 'AvatarID'),
  [NS + 'ServerAvatarRequestResponseMessage']: (m) => (isStr(m.AvatarID) ? null : 'AvatarID'),
  [NS + 'ServerAssignColourMessage']: () => null,
  [NS + 'ServerColourMessage']: () => null,
  [NS + 'ServerCategorySelectChoices']: (m) => (isList(m.CategoryChoices) ? null : 'CategoryChoices'),
  [NS + 'ServerRequestCategorySelectChoice']: () => null,
  [NS + 'ServerBeginCategorySelectOverride']: () => null,
  [NS + 'ServerStopCategorySelectOverride']: () => null,
  [NS + 'ServerCategorySelectOverrideSuccess']: () => null,
  [NS + 'ServerBeginPowerPlayPhase']: (m) => (isList(m.PowerPlays) ? null : 'PowerPlays'),
  [NS + 'ServerRequestPowerPlayChoice']: () => null,
  [NS + 'ServerBeginTriviaAnsweringPhase']: question('Answers'),
  [NS + 'ServerBeginLinkingAnsweringPhase']: question('LinkingAnswers'),
  [NS + 'ServerRequestLinkingAnswer']: () => null,
  [NS + 'ServerBeginSortingAnsweringPhase']: question('SortingAnswers'),
  [NS + 'ServerRequestSortingAnswer']: () => null,
  [NS + 'ServerBeginGuesstimateAnsweringPhase']: (m) =>
    (isStr(m.QuestionText) && isNum(m.MinimumValue) && isNum(m.MaximumValue) ? null : 'range'),
  [NS + 'ServerRequestGuesstimateAnswer']: () => null,
  [NS + 'ServerRequestEndOfGameFactCount']: () => null,
};

export const GAME_TO_PHONE = Object.freeze(Object.keys(RULES));

// null when the message is valid and known, else the reason it is dropped.
export function checkGameMessage(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'not an object';
  if (typeof m.TypeString !== 'string') return 'no TypeString';
  const rule = RULES[m.TypeString];
  if (!rule) return 'unknown type ' + m.TypeString;
  const why = rule(m);
  return why ? m.TypeString + ': ' + why : null;
}

// The part of a TypeString after the namespace.
export function shortType(typeString) {
  const s = str(typeString);
  return s.startsWith(NS) ? s.slice(NS.length) : s;
}

// Unity colour ({r,g,b} as 0..1 floats or 0..255 bytes) -> "rgb(r, g, b)", or null.
export function cssColour(c) {
  if (!c || typeof c !== 'object') return null;
  const parts = [c.r, c.g, c.b].map(Number);
  if (parts.some((v) => !Number.isFinite(v))) return null;
  const bytes = parts.some((v) => v > 1);
  const to = (v) => Math.max(0, Math.min(255, Math.round(bytes ? v : v * 255)));
  return `rgb(${to(parts[0])}, ${to(parts[1])}, ${to(parts[2])})`;
}
