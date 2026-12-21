// Frantics as the page shell sees it (see ../index.js).

import { neutralAssets } from '../../assets/assets.js';
import { TEXTS } from './texts.js';

// Whether the page's fragment asks for our own look ("look=own").
export function ownLook(hash) {
  return /(?:^#?|&)look=own(?:&|$)/.test(String(hash || ''));
}

export const page = Object.freeze({
  id: 'frantics',
  texts: TEXTS,
  screens: Object.freeze({
    'fr-play': 'screens/play.js',
  }),
  // Our own look, or the app's art if the build unpacked it (see art.js).
  // "look=own" in the link's fragment keeps our own whatever the build
  // holds. The shared screens keep the plain look.
  async loadArt({ base, body }) {
    const assets = neutralAssets();
    const { loadArt, applyArt } = await import('./art.js');
    const locale = (globalThis.document && document.documentElement.lang) || (globalThis.navigator && navigator.language) || '';
    assets.frantics = { art: await loadArt(base, { own: ownLook(globalThis.location && location.hash), locale }) };
    applyArt(body, assets.frantics.art);
    return assets;
  },
  loadDef: async () => (await import('./def.js')).def,
});
