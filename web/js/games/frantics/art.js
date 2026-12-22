// The original art for the Frantics screens, cut from the player's own copy
// of the app by the build (frantics/art/manifest.json, see
// pipeline/build_frantics.py). Without it every lookup returns null and the
// screens keep our own look, drawn by css/frantics.css.
//
// manifest.json:
//   { "colors": { "background", "surface", "accent", "highlight", "text", "buttonText": CSS colour },
//     "font": "file.otf",
//     "images": { slot: "file.png", ... },
//     "tint": [slot, ...],
//     "languages": ["en-gb", "ru-ru", ...],
//     "playerColors": { "byId": [CSS colour, ...], "default": CSS colour },
//     "howToPlay": { level: ["gyro3d", "button", ...] },
//     "sounds": { "ring" | "message" | "hangup": "file.ogg" },
//     "voice": { language: ["file.ogg", ...] } }
// For each language there is texts/<language>.json with the games' titles,
// how-to-win lines and the fox's secret missions as the app words them:
//   { "titles": { level: text }, "howToWin": { level: text },
//     "missions": { kind: text with {0} for a player's name }, "gameMissions": { level: text },
//     "tips": { TacticalGameKey: the fox's tip, a player's name follows },
//     "ui": { a key of our texts.js: the app's wording }, "boosts": { boost type: name },
//     "boostNotes": { boost type: what it does },
//     "howToPlay": { "<level>-<n>": the line beside the level's n-th control } }
// Slots: see SLOTS. A slot can also be given per level ("buttonIcon.Chair")
// or per round ("chairMap.2"); the screens ask for the most specific first.
// A slot listed in "tint" is a grey picture that takes the accent colour.

export const SLOTS = Object.freeze({
  background: 'behind every screen, covers the screen',
  button: 'the big action button, drawn under its label',
  buttonIcon: 'a picture on the big button in place of its word',
  pad: 'the swipe and launch area',
  padIcon: 'the hint in the middle of the swipe area',
  knob: 'the handle of the launcher',
  tiltRing: 'the tilt indicator ring',
  tiltDot: 'the tilt indicator dot',
  chairMap: 'the arena map for placing a mine, 3:4',
  chairMask: 'where on the arena map a mine may go: white allowed, black not',
  mine: 'the mark left where the mine goes, the spot in its middle',
  tv: 'the picture on "look at the TV"',
  wait: 'the picture while waiting for the other players',
  win: 'the picture on a win',
  lose: 'the picture on a loss',
  coin: 'the coin beside the coin count',
  crown: 'the crown beside the crown count',
  fox: 'the fox, on his phone call in Secret',
  phone: 'the handset on the button that answers the fox',
  message: 'the picture for a message coming in from the fox',
  boost: 'an auction lot or a sabotage, per boost type ("boost.12")',
  topBar: 'the app\'s layout: the bar across the top, grey, takes the accent colour',
  tabLeft: 'the app\'s layout: the tab under the bar that holds the crowns',
  tabRight: 'the app\'s layout: the tab under the bar that holds the coins',
  buttonBase: 'the app\'s layout: the dark clay the big button sits in',
  wideButton: 'the app\'s layout: a wide button, grey, takes a colour',
  wideBase: 'the app\'s layout: the dark clay a wide button sits in',
  roundButton: 'the app\'s layout: the round "?" button, grey',
  timer: 'the app\'s layout: the dial of a timer',
  timerHand: 'the app\'s layout: the hand of a timer',
  panel: 'the app\'s layout: the dark panel behind a row of players',
  marker: 'the app\'s layout: the strip behind a short instruction, grey',
  ring: 'the app\'s layout: the ring round a face, grey, takes the accent colour',
  aimRing: 'the app\'s layout: the dotted circle round the launcher',
  animal: 'an animal of the lobby, per name ("animal.cow")',
  roundBase: 'the app\'s layout: the dark clay a round button sits in',
  hangUp: 'the handset on the button that ends the fox\'s call',
  slider: 'the app\'s layout: the groove of the bid slider',
  sliderHandle: 'the app\'s layout: the handle of the bid slider, grey',
  tag: 'the app\'s layout: the tag that holds the bid, grey',
  trapMap: 'Trappy\'s field, 3:4, five stones wide and nine deep',
  howPanel: 'the app\'s layout: the panel behind "how to play"',
  playerButton: 'the app\'s layout: the clay a player to choose sits on, grey',
  nameTag: 'the app\'s layout: the tag with a player\'s name',
  aimHead: 'the app\'s layout: the head of the launcher\'s arrow, grey',
  aimShaft: 'the app\'s layout: the shaft of the launcher\'s arrow',
  tiltDots: 'the app\'s layout: the dotted circle of the tilt ring',
  tiltLine: 'the app\'s layout: the groove for tilting left and right',
  tiltLineDots: 'the app\'s layout: the dotted line of that groove',
  tiltSide: 'how to play: tilt left and right',
  tiltAny: 'how to play: tilt any way',
});

const COLOR_VARS = Object.freeze({
  background: '--fr-bg',
  surface: '--fr-surface',
  accent: '--fr-accent',
  highlight: '--fr-lemon',
  text: '--fr-text',
  buttonText: '--fr-button-text',
});

const SAFE_FILE = /^[A-Za-z0-9_.-]+\.(png|jpe?g|webp|otf|ttf|woff2?)$/i;
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)|[a-z]+)$/i;
const SAFE_KEY = /^[A-Za-z]+(\.[A-Za-z0-9_-]+)?$/;

const TEXT_KINDS = ['titles', 'howToWin', 'missions', 'gameMissions', 'tips', 'ui', 'boosts', 'boostNotes', 'howToPlay'];
const NO_TEXTS = Object.freeze(Object.fromEntries(TEXT_KINDS.map((k) => [k, Object.freeze({})])));
const HOW_TO_KINDS = ['button', 'gyro2d', 'gyro3d', 'drag', 'swipe'];
const SAFE_SOUND = /^[A-Za-z0-9_.-]+\.(ogg|mp3|m4a|wav)$/i;

export const NO_ART = Object.freeze({
  has: false, colors: Object.freeze({}), font: null, images: Object.freeze({}), image: () => null, tinted: () => false,
  languages: Object.freeze([]), texts: NO_TEXTS, howToPlay: () => [], sound: () => null, voice: () => [],
  playerColor: () => null,
});

const SAFE_LANGUAGE = /^[a-z]{2}-[a-z]{2}$/;

// Which of the art's languages suits a locale ("ru-RU", "pt"): the same
// one, one of the same tongue, or British English.
export function pickLanguage(languages, locale) {
  const want = String(locale || '').toLowerCase();
  const list = languages || [];
  return list.find((l) => l === want) || list.find((l) => l.slice(0, 2) === want.slice(0, 2))
    || list.find((l) => l === 'en-gb') || null;
}

// Checks a parsed texts file: level -> short plain text.
export function readTexts(json) {
  const out = Object.fromEntries(TEXT_KINDS.map((k) => [k, {}]));
  for (const kind of Object.keys(out)) {
    const part = json && typeof json === 'object' ? json[kind] : null;
    for (const [level, text] of Object.entries(part && typeof part === 'object' && !Array.isArray(part) ? part : {})) {
      if (/^[A-Za-z0-9_-]+$/.test(level) && typeof text === 'string' && text) out[kind][level] = text.slice(0, 300);
    }
  }
  return out;
}

// Checks a parsed manifest.json and resolves its files against base.
export function readArt(json, base) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return NO_ART;
  const colors = {};
  for (const [k, v] of Object.entries(json.colors || {})) {
    if (COLOR_VARS[k] && typeof v === 'string' && SAFE_COLOR.test(v.trim())) colors[k] = v.trim();
  }
  const url = (f) => (typeof f === 'string' && SAFE_FILE.test(f) ? base + f : null);
  const images = {};
  for (const [k, v] of Object.entries(json.images || {})) {
    if (SAFE_KEY.test(k) && SLOTS[k.split('.')[0]] && url(v)) images[k] = url(v);
  }
  const tints = new Set();
  for (const k of Array.isArray(json.tint) ? json.tint : []) {
    if (typeof k === 'string' && images[k]) tints.add(images[k]);
  }
  const object = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const sound = (f) => (typeof f === 'string' && SAFE_SOUND.test(f) ? base + f : null);
  const sounds = {};
  for (const [k, f] of Object.entries(object(json.sounds))) if (/^[a-z]+$/.test(k) && sound(f)) sounds[k] = sound(f);
  const voices = {};
  for (const [lang, files] of Object.entries(object(json.voice))) {
    const list = (Array.isArray(files) ? files : []).map(sound).filter(Boolean);
    if (SAFE_LANGUAGE.test(lang) && list.length) voices[lang] = list;
  }
  const how = {};
  for (const [level, kinds] of Object.entries(object(json.howToPlay))) {
    if (/^[A-Za-z0-9]+$/.test(level) && Array.isArray(kinds)) how[level] = kinds.map((k) => (HOW_TO_KINDS.includes(k) ? k : ''));
  }
  const palette = object(json.playerColors);
  const safeColor = (v) => (typeof v === 'string' && SAFE_COLOR.test(v.trim()) ? v.trim() : null);
  const byId = (Array.isArray(palette.byId) ? palette.byId : []).map(safeColor);
  return {
    has: true,
    // the colour of a player's controls by the console's colour id; null
    // when the build did not take the app's colours
    playerColor: (id) => (Number.isInteger(id) && byId[id]) || safeColor(palette.default),
    colors,
    // the controls a level's how-to-play panel lists, '' for one unknown here
    howToPlay: (level) => how[level] || [],
    sound: (name) => sounds[name] || null,
    // the fox's lines in the language nearest to a locale
    voice: (locale) => voices[pickLanguage(Object.keys(voices), locale)] || [],
    font: url(json.font),
    languages: (Array.isArray(json.languages) ? json.languages : []).filter((l) => typeof l === 'string' && SAFE_LANGUAGE.test(l)),
    texts: NO_TEXTS,
    images,
    // image('chairMap', 'Chair', 2) -> chairMap.2, chairMap.Chair or chairMap
    image(slot, ...more) {
      for (const m of more.filter((x) => x !== undefined && x !== null && x !== '').reverse()) {
        if (images[slot + '.' + m]) return images[slot + '.' + m];
      }
      return images[slot] || null;
    },
    // whether a picture image() returned is a grey one to colour
    tinted: (pictureUrl) => tints.has(pictureUrl),
  };
}

// Absolute, because the pictures are also used as masks from the
// stylesheet's side, where a relative address would be read against the
// wrong file.
function pageUrl(base) {
  try { return new URL(base, globalThis.document.baseURI).href; } catch { return base; }
}

// The app's art if the build holds it. own: our own look whatever the build
// holds ("look=own" in the page's link).
export async function loadArt(base, { fetch: fetchFn = globalThis.fetch?.bind(globalThis), own = false, locale = '' } = {}) {
  if (own || !fetchFn) return NO_ART;
  const dir = pageUrl(base) + 'art/';
  let art;
  try {
    const res = await fetchFn(dir + 'manifest.json', { cache: 'no-cache' });
    if (!res || !res.ok) return NO_ART;
    art = readArt(await res.json(), dir);
  } catch {
    return NO_ART;
  }
  const language = pickLanguage(art.languages, locale);
  if (language) {
    try {
      const res = await fetchFn(dir + 'texts/' + language + '.json', { cache: 'no-cache' });
      if (res && res.ok) art.texts = readTexts(await res.json());
    } catch {
      // the titles are an extra: the pictures stay
    }
  }
  return art;
}

// Puts the art's colours and font on an element as CSS variables.
export function applyArt(el, art) {
  for (const [k, v] of Object.entries(art.colors)) el.style.setProperty(COLOR_VARS[k], v);
  const fonts = el.ownerDocument && el.ownerDocument.fonts;
  if (art.font && typeof FontFace !== 'undefined' && fonts) {
    try {
      const face = new FontFace('fr-art', `url("${art.font}")`);
      fonts.add(face);
      face.load().catch(() => {});
      el.style.setProperty('--fr-font', '"fr-art", var(--fr-font-default)');
    } catch {
      // an unusable font: the default stays
    }
  }
}

// Shows a picture of the art as an element's background; false when there
// is none and the element keeps its own drawing. A tinted picture is also
// the element's mask, so the accent colour fills only its shape.
export function slotBackground(el, url, tinted = false) {
  if (!url) return false;
  const css = `url("${url}")`;
  el.style.backgroundImage = css;
  el.classList.add('fr-art');
  el.classList.toggle('fr-tinted', !!tinted);
  el.style.webkitMaskImage = tinted ? css : '';
  el.style.maskImage = tinted ? css : '';
  return true;
}
