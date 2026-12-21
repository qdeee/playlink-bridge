// Every screen id of the view machine mapped to its module. Each module is
// loaded with a dynamic import, so a missing or broken module only breaks its
// own screen.

import { GAMES } from '../games/index.js';

// Screens every game uses.
const SHARED_SCREENS = {
  connect: './screens/connect.js',
  joined: './screens/joined.js',
  name: './screens/name.js',
  selfie: './screens/selfie.js',
  holding: './screens/holding.js',
  continue: './screens/continue.js',
};

// Each game's own screens (js/games/<id>/page.js), by game id.
const GAME_SCREENS = Object.fromEntries(Object.values(GAMES).map((g) => [
  g.id, Object.fromEntries(Object.entries(g.screens).map(([id, path]) => [id, `../games/${g.id}/${path}`])),
]));

export const SCREEN_MODULES = Object.assign({ ...SHARED_SCREENS }, ...Object.values(GAME_SCREENS));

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
