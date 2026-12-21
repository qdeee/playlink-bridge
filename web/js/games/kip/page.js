// Knowledge is Power as the page shell sees it (see ../index.js).

import { neutralAssets } from '../../assets/assets.js';
import { TEXTS } from './texts.js';

// The round colours the console sends, as CSS variables.
export function applyTints(body, tints) {
  const set = (name, value) => (value ? body.style.setProperty(name, value) : body.style.removeProperty(name));
  set('--kip-bg', tints && tints.background);
  set('--kip-primary', tints && tints.primary);
  set('--kip-secondary', tints && tints.secondary);
}

export const page = Object.freeze({
  id: 'kip',
  texts: TEXTS,
  screens: Object.freeze({
    'kip-avatar': 'screens/avatar.js',
    'kip-category': 'screens/category.js',
    'kip-powerplay': 'screens/powerplay.js',
    'kip-trivia': 'screens/trivia.js',
    'kip-linking': 'screens/linking.js',
    'kip-sorting': 'screens/sorting.js',
    'kip-guesstimate': 'screens/guesstimate.js',
    'kip-fact': 'screens/fact.js',
  }),
  // the shared screens keep their plain look; this game's own art hangs off assets.kip
  async loadArt({ body }) {
    const assets = neutralAssets();
    const { loadKipArt, applyKipArt } = await import('./art.js');
    assets.kip = await loadKipArt({});
    applyKipArt(body, assets.kip);
    (await import('./fullscreen.js')).installFullscreen();
    return assets;
  },
  start({ game, body }) {
    game.on('state', (s) => applyTints(body, s && s.tints));
  },
  loadDef: async () => (await import('./def.js')).def,
});
