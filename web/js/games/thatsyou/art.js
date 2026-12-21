// That's You!'s own parts of the art: player cards and the scenario pictures
// (the table behind every screen and the scenario card of a round).

import { loadAssets, isSafePath, pathMap } from '../../assets/assets.js';

function parseScenarios(json) {
  const out = {};
  if (!json || typeof json !== 'object') return out;
  for (const [id, s] of Object.entries(json)) {
    if (!s || typeof s !== 'object') continue;
    const background = isSafePath(s.background) ? s.background : null;
    const card = isSafePath(s.card) ? s.card : null;
    if (!background && !card) continue;
    out[String(id)] = { background, card, tiled: s.tiled === true };
  }
  return out;
}

export const SECTIONS = Object.freeze({ cards: pathMap, scenarios: parseScenarios });

// The picture of a player card, or null without the art.
export function cardUrl(assets, cardId) {
  return assets && assets.url ? assets.url(`cards.${cardId}`) : null;
}

// { background, card, tiled } of a scenario (-1 = the lobby), or null.
export function scenarioArt(assets, id) {
  const s = assets && assets.manifest && assets.manifest.scenarios ? assets.manifest.scenarios[String(id)] : null;
  if (!s) return null;
  return { background: assets.url(`scenarios.${id}.background`), card: assets.url(`scenarios.${id}.card`), tiled: s.tiled };
}

export async function loadArt(opts = {}) {
  const assets = await loadAssets({ ...opts, sections: SECTIONS });
  assets.backdrop = (state) => {
    const id = state && state.scenario !== undefined && state.scenario !== null ? state.scenario : -1;
    const s = scenarioArt(assets, id) || scenarioArt(assets, -1);
    return s && s.background ? { url: s.background, tiled: s.tiled } : null;
  };
  return assets;
}
