// Knowledge is Power art, font and fact list copied from the app at build
// time (kip/manifest.json, see pipeline/build_kip.py). Without it every
// lookup returns null and the screens draw their plain look.

import { spriteBackground } from '../../assets/assets.js';

const BASE = 'kip/';

const safe = (p) => typeof p === 'string' && /^art\/[A-Za-z0-9._-]+$/.test(p);

export function emptyKipArt() {
  return { has: false, image: () => null, avatar: () => null, door: () => null, sprite: () => null, font: null, facts: [] };
}

export function kipArtFrom(manifest, base = BASE) {
  if (!manifest || typeof manifest !== 'object') return emptyKipArt();
  const pick = (table, key) => (table && typeof table === 'object' && safe(table[key]) ? base + table[key] : null);
  const doors = Array.isArray(manifest.doors) ? manifest.doors.filter(safe) : [];
  return {
    has: true,
    image: (name) => pick(manifest.images, name),
    avatar: (id) => pick(manifest.avatars, id),
    // DoorIndex of a category choice -> one of the door pictures
    door: (index) => (doors.length && Number.isInteger(index) ? base + doors[((index % doors.length) + doors.length) % doors.length] : null),
    // One sprite of an atlas, in the shape spriteBackground() takes.
    sprite(name) {
      const s = manifest.sprites && typeof manifest.sprites === 'object' ? manifest.sprites[name] : null;
      if (!s || !safe(s.image)) return null;
      const n = ['x', 'y', 'w', 'h', 'sheetW', 'sheetH'].map((k) => Number(s[k]));
      if (!n.every((v) => Number.isFinite(v) && v >= 0) || !n[2] || !n[3]) return null;
      return { url: base + s.image, x: n[0], y: n[1], w: n[2], h: n[3], sheetW: n[4], sheetH: n[5] };
    },
    font: safe(manifest.font) ? base + manifest.font : null,
    facts: Array.isArray(manifest.facts) ? manifest.facts.filter((k) => typeof k === 'string') : [],
  };
}

// Absolute, because a relative url() inside a CSS variable is resolved against
// the stylesheet that uses it, not against the page.
function pageBase(base) {
  try { return new URL(base, globalThis.document.baseURI).href; } catch { return base; }
}

export async function loadKipArt({ fetch: fetchFn = globalThis.fetch?.bind(globalThis), base = pageBase(BASE) } = {}) {
  try {
    const res = await fetchFn(`${base}manifest.json`, { cache: 'no-cache' });
    if (!res || !res.ok) return emptyKipArt();
    return kipArtFrom(await res.json(), base);
  } catch {
    return emptyKipArt();
  }
}

// Shows a sprite as the background of an element; false when it is not there.
// The app keeps some pictures as tint masks: red holds the grey picture and
// green says how much of the widget's colour each pixel takes (its shader is
// "Transparent Colored TintMask"). mixTint does that for one RGBA buffer.
export function mixTint(data, tint) {
  for (let i = 0; i < data.length; i += 4) {
    const lum = data[i];
    const m = data[i + 1] / 255;
    data[i] = lum * (1 - m + m * tint[0]);
    data[i + 1] = lum * (1 - m + m * tint[1]);
    data[i + 2] = lum * (1 - m + m * tint[2]);
  }
  return data;
}

const tinted = new Map();

// A coloured copy of a tint-mask sheet as a blob URL, or null.
export function tintedSheet(url, tint, doc = globalThis.document) {
  const key = `${url}|${tint.join(',')}`;
  if (!tinted.has(key)) {
    tinted.set(key, new Promise((resolve) => {
      const img = new globalThis.Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        try {
          const c = doc.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          const px = g.getImageData(0, 0, c.width, c.height);
          mixTint(px.data, tint);
          g.putImageData(px, 0, 0);
          c.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null));
        } catch { resolve(null); }
      };
      img.src = url;
    }));
  }
  return tinted.get(key);
}

export function paintSprite(el, art, name) {
  const s = art && art.has ? art.sprite(name) : null;
  if (!s) return false;
  Object.assign(el.style, spriteBackground(s));
  return true;
}

const CSS_IMAGES = ['ice1', 'ice2', 'ice3', 'ice4', 'ice5', 'explosion', 'scrollClosed', 'scrollOpen'];

// Hands the pictures to the stylesheet as --kip-<name> and loads the heading font.
export function applyKipArt(body, art, doc = globalThis.document) {
  if (!art || !art.has) return;
  body.classList.add('kip-art');
  for (const name of CSS_IMAGES) {
    const url = art.image(name);
    if (url) body.style.setProperty(`--kip-${name}`, `url("${url}")`);
  }
  if (art.font && doc && doc.fonts && typeof globalThis.FontFace === 'function') {
    const face = new globalThis.FontFace('KipHeading', `url("${art.font}")`);
    face.load().then((f) => {
      doc.fonts.add(f);
      body.style.setProperty('--font-heading', '"KipHeading", var(--font-system)');
    }).catch(() => {});
  }
}
