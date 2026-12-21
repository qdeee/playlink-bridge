// Every screen id of the view machine mapped to its module. Each module is
// loaded with a dynamic import, so a missing or broken module only breaks its
// own screen.

// Screens both games use.
const SHARED_SCREENS = {
  connect: './screens/connect.js',
  joined: './screens/joined.js',
  name: './screens/name.js',
  selfie: './screens/selfie.js',
  holding: './screens/holding.js',
  continue: './screens/continue.js',
};

// Screens of one game each, keyed by the game id of the join link.
const GAME_SCREENS = {
  thatsyou: {
    card: '../games/thatsyou/screens/card.js',
    confirm: '../games/thatsyou/screens/confirm.js',
    'quickdraw-holding': '../games/thatsyou/screens/quickdrawholding.js',
    joker: '../games/thatsyou/screens/joker.js',
    answer: '../games/thatsyou/screens/answer.js',
    draw: '../games/thatsyou/screens/draw.js',
    text: '../games/thatsyou/screens/text.js',
    photo: '../games/thatsyou/screens/photo.js',
    mimic: '../games/thatsyou/screens/mimic.js',
  },
  kip: {
    'kip-avatar': '../games/kip/screens/avatar.js',
    'kip-category': '../games/kip/screens/category.js',
    'kip-powerplay': '../games/kip/screens/powerplay.js',
    'kip-trivia': '../games/kip/screens/trivia.js',
    'kip-linking': '../games/kip/screens/linking.js',
    'kip-sorting': '../games/kip/screens/sorting.js',
    'kip-guesstimate': '../games/kip/screens/guesstimate.js',
    'kip-fact': '../games/kip/screens/fact.js',
  },
};

export const SCREEN_MODULES = { ...SHARED_SCREENS, ...GAME_SCREENS.thatsyou, ...GAME_SCREENS.kip };

// The game a screen belongs to, or null for a shared one.
export function screenGame(id) {
  for (const game of Object.keys(GAME_SCREENS)) {
    if (Object.prototype.hasOwnProperty.call(GAME_SCREENS[game], id)) return game;
  }
  return null;
}

export const OVERLAY_MODULES = {
  pause: './overlays/pause.js',
  leave: './overlays/leave.js',
  popup: './overlays/popup.js',
  reconnecting: './overlays/reconnecting.js',
  'bad-connection': './overlays/badconnection.js',
};

const cache = new Map();

function load(table, kind, id, importer) {
  const path = Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
  if (!path) return Promise.reject(new Error(`unknown ${kind} ${id}`));
  const key = `${kind}:${id}`;
  if (!cache.has(key)) {
    const p = Promise.resolve().then(() => importer(path)).then((mod) => {
      if (!mod || typeof mod.mount !== 'function') throw new Error(`${kind} ${id} has no mount()`);
      return mod;
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key);
}

// The specifier is resolved relative to this module (ui/), as import() does.
const defaultImporter = (path) => import(path);

export function loadScreen(id, importer = defaultImporter) {
  return load(SCREEN_MODULES, 'screen', id, importer);
}

export function loadOverlay(id, importer = defaultImporter) {
  return load(OVERLAY_MODULES, 'overlay', id, importer);
}

export function clearRegistryCache() {
  cache.clear();
}
