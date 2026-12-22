// The games this page can play. Code outside js/games/ knows a game only
// through its page.js:
//
//   id        the "g" value of the join link, and the game's folder name here
//             and in the built page (art and extracted texts)
//   texts     built-in texts per language code (see i18n.js)
//   screens   screen id -> module path inside the game's folder
//   loadArt({ base, body, locale })  -> the assets object for the screens
//   start({ game, body })    optional: once the session object exists
//   loadDef() -> what game.js needs to play it (see def.js)

import { page as thatsyou } from './thatsyou/page.js';
import { page as kip } from './kip/page.js';
import { page as frantics } from './frantics/page.js';

export const GAMES = Object.freeze({ [thatsyou.id]: thatsyou, [kip.id]: kip, [frantics.id]: frantics });
export const GAME_IDS = Object.freeze(Object.keys(GAMES));
