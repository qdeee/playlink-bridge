// That's You! as the page shell sees it (see ../index.js).

import { loadArt } from './art.js';
import { TEXTS } from './texts.js';

export const page = Object.freeze({
  id: 'thatsyou',
  texts: TEXTS,
  screens: Object.freeze({
    card: 'screens/card.js',
    confirm: 'screens/confirm.js',
    'quickdraw-holding': 'screens/quickdrawholding.js',
    joker: 'screens/joker.js',
    answer: 'screens/answer.js',
    draw: 'screens/draw.js',
    text: 'screens/text.js',
    photo: 'screens/photo.js',
    mimic: 'screens/mimic.js',
  }),
  loadArt: ({ base }) => loadArt({ base }),
  loadDef: async () => (await import('./def.js')).def,
});
