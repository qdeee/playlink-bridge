// Frantics as the page shell sees it (see ../index.js).

import { neutralAssets } from '../../assets/assets.js';
import { TEXTS } from './texts.js';

export const page = Object.freeze({
  id: 'frantics',
  texts: TEXTS,
  screens: Object.freeze({
    'fr-play': 'screens/play.js',
  }),
  // plain look: the app's art is not unpacked for this game yet
  async loadArt() {
    return neutralAssets();
  },
  loadDef: async () => (await import('./def.js')).def,
});
