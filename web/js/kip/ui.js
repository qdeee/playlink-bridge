// Shared bits of the Knowledge is Power screens: our own texts (English and
// Russian), power play names and a countdown bar.

import { POWER } from './messages.js';
import { EN, RU } from './texts.js';

// Our text key -> the key of the same text in the app's localisation files.
export const APP_KEYS = Object.freeze({
  avatarTitle: 'AvatarSelectChooseCharacterInstruction',
  avatarTaken: 'AvatarSelectReservedLabel',
  categoryTitle: 'CategorySelectInstructionLabel',
  overrideTitle: 'OverruleInstructionLabel',
  overrideHelp: 'OverruleOnceInstructionLabel',
  overrideButton: 'OverruleButtonLabel',
  overrideSent: 'OverruleAttemptingLabel',
  powerTitle: 'PowerPlaySelectAbilityInstructionLabel',
  powerTarget: 'PowerPlaySelectTargetInstructionLabel',
  powerEveryone: 'PowerPlayTargetAllHeadingLabel',
  powerNew: 'PowerPlaySelectNewLabel',
  wrong: 'FinaleWrongAnswerHint',
  toGo: 'LinkingAndSortingCounterLabel',
  bombHint: 'BombHintMessage',
  iceHint: 'TutorialHintIce',
  gloopHint: 'TutorialHintPaint',
  factClosed: 'PartyGameFactClosedInstruction',
  factOpen: 'PartyGameFactOpenInstruction',
  'power.1': 'PowerPlayName_Bet', 'powerHelp.1': 'PowerPlayDescription_Bet',
  'power.4': 'PowerPlayName_Freeze', 'powerHelp.4': 'PowerPlayDescription_Freeze',
  'power.5': 'PowerPlayName_Bomb', 'powerHelp.5': 'PowerPlayDescription_Bomb',
  'power.6': 'PowerPlayName_Conceal', 'powerHelp.6': 'PowerPlayDescription_Conceal',
  'power.7': 'PowerPlayName_Paint', 'powerHelp.7': 'PowerPlayDescription_Paint',
  'power.8': 'PowerPlayName_Flashpoints', 'powerHelp.8': 'PowerPlayDescription_Flashpoints',
  'power.10': 'PowerPlayName_PaintFreeze', 'powerHelp.10': 'PowerPlayDescription_PaintFreeze',
  'power.11': 'PowerPlayName_FreezeBomb', 'powerHelp.11': 'PowerPlayDescription_FreezeBomb',
  'power.12': 'PowerPlayName_PaintConceal', 'powerHelp.12': 'PowerPlayDescription_PaintConceal',
});

export function pickTexts(locale) {
  return String(locale || '').toLowerCase().startsWith('ru') ? RU : EN;
}

function browserLocale() {
  const n = globalThis.navigator;
  return (n && (n.language || (n.languages && n.languages[0]))) || 'en';
}

// Text for a key of the tables above; {0}, {1} are replaced by args.
export function kt(ctx, key, ...args) {
  const i18n = ctx && ctx.i18n;
  const locale = (i18n && i18n.locale) || browserLocale();
  const table = pickTexts(locale);
  let s = table[key] !== undefined ? table[key] : EN[key] !== undefined ? EN[key] : key;
  // the app's own wording, when the build brought its texts along
  const appKey = APP_KEYS[key];
  if (appKey && i18n && i18n.hasAppText) {
    const own = i18n.t(appKey, ...args);
    if (typeof own === 'string' && own && own !== appKey) s = own;
  }
  args.forEach((a, i) => { s = s.split(`{${i}}`).join(String(a)); });
  return s;
}

const ICE = '\u2744';
const BOMB = '\u{1F4A3}';
const BUG = '\u{1F41B}';
const GLOOP = '\u{1F7E2}';

export const BOMB_ICON = BOMB;

export const POWER_ICON = Object.freeze({
  [POWER.Freeze]: ICE, [POWER.Bomb]: BOMB, [POWER.Overload]: BUG, [POWER.Paint]: GLOOP,
  [POWER.GloopFreeze]: GLOOP + ICE, [POWER.FreezeBomb]: ICE + BOMB, [POWER.GloopNibblers]: GLOOP + BUG,
});

export const powerName = (ctx, type) => kt(ctx, `power.${type}`).replace(/^power\.\d+$/, `POWER PLAY ${type}`);
export const powerHelp = (ctx, type) => kt(ctx, `powerHelp.${type}`).replace(/^powerHelp\.\d+$/, '');

// A bar that runs out in `seconds` (CSS animation; hidden when there is no limit).
export function timerBar(h, seconds) {
  const fill = h('div', { class: 'kip-timer-fill' });
  const bar = h('div', { class: 'kip-timer', attrs: { 'aria-hidden': 'true' } }, fill);
  if (seconds > 0) fill.style.animationDuration = `${seconds}s`;
  else bar.hidden = true;
  return bar;
}

export function avatarLabel(id) {
  const s = String(id || '').replace(/_/g, ' ').toLowerCase();
  return s.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

// Picture of an avatar from the app's art, or a tile with its name.
export function avatarFace(ctx, id) {
  const { h, assets } = ctx;
  const url = assets && assets.kip ? assets.kip.avatar(id) : null;
  if (url) return h('img', { class: 'kip-avatar-art', attrs: { src: url, alt: avatarLabel(id), draggable: 'false' } });
  return h('span', { class: 'kip-avatar-tile', text: avatarLabel(id) });
}

export function shuffled(items, random = Math.random) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
