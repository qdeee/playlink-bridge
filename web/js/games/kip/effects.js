// The obstacles of a trivia question, modelled on the original app: gloop is
// scratched off layer by layer, bombs wander over the answers and blow up
// when touched, ice cracks under every tap. Sizes and speeds are the app's
// own, measured on its 2048 x 1152 canvas. Browser only.

import { paintSprite, tintedSheet } from './art.js';
import { spriteBackground } from '../../assets/assets.js';

export const GLOOP_CLEAR = 0.6; // propForClear: share of a layer to wipe away
export const BOMB_SPEED = 450 / 1152; // screen heights per second
export const BOMB_SIZE = 240 / 1152; // of the screen height
// Where the bombs start (fractions of the half-size of their area) and in
// which direction (degrees), in the order the app uses them.
export const BOMB_STARTS = [[-1, 1], [0, 0.75], [1, 1], [0.75, 0], [1, -1], [0, -0.75], [-1, -1], [-0.75, 0], [-0.5, 0.5], [0.5, 0.25], [0.5, -0.5], [-0.25, -0.5], [0, 0]];
export const BOMB_DIRECTIONS = [345, 195, 165, 330, 210, 150, 315, 135];
const GLOOP_COLOURS = ['#58c322', '#9b4fd6', '#e8437a'];
const SPLATS = ['splat1', 'splat2', 'splat3', 'splat4'];
const BUGS = ['concealBug_blue', 'concealBug_fuscia', 'concealBug_indigo', 'concealBug_pink', 'concealBug_purple'];
const TAP_FRAMES = ['IceTap_01', 'IceTap_02', 'IceTap_03', 'IceTap_04', 'IceTap_05'];

function loadImages(art) {
  if (!art || !art.has || typeof globalThis.Image !== 'function') return [];
  return SPLATS.map((name) => art.image(name)).filter(Boolean).map((src) => {
    const img = new globalThis.Image();
    img.decoding = 'async';
    img.src = src;
    return img;
  });
}

// A movement on the screen in the page's own axes: they differ when the game
// is drawn turned on its side (see kip.css).
export function localDelta(dx, dy, doc = globalThis.document) {
  const app = doc && doc.getElementById ? doc.getElementById('app') : null;
  const t = app && globalThis.getComputedStyle ? globalThis.getComputedStyle(app).transform : '';
  const m = /^matrix\(([^)]+)\)$/.exec(t || '');
  if (!m) return { x: dx, y: dy };
  const [a, b, c, d] = m[1].split(',').map(Number);
  const det = a * d - b * c || 1;
  return { x: (d * dx - c * dy) / det, y: (-b * dx + a * dy) / det };
}

// Position of a pointer inside an element in the element's own pixels, also
// when the page is drawn turned on its side.
export function localPoint(ev, el) {
  const rect = el.getBoundingClientRect();
  const d = localDelta(ev.clientX - (rect.left + rect.width / 2), ev.clientY - (rect.top + rect.height / 2));
  return { x: d.x + el.offsetWidth / 2, y: d.y + el.offsetHeight / 2 };
}

// The whole-second clock of the answering screens.
export function createClock(h, duration) {
  const el = h('span', { class: 'kip-clock', attrs: { 'aria-hidden': 'true' } });
  const until = Date.now() + Math.max(0, Number(duration) || 0) * 1000;
  const tick = () => { el.textContent = String(Math.max(0, Math.ceil((until - Date.now()) / 1000))); };
  tick();
  el.hidden = !(duration > 0);
  const id = duration > 0 ? setInterval(tick, 250) : null;
  return { el, stop() { if (id) clearInterval(id); } };
}

// A canvas over one answer (larger than the answer, as the app's splats are).
// onLayer(cleared) is called for every layer wiped away; after the last one
// the canvas removes itself.
export function createGloop({ host, layers, art, onLayer, slot = 0 }) {
  const canvas = globalThis.document.createElement('canvas');
  canvas.className = 'kip-gloop';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const images = loadImages(art);
  let left = layers;
  let full = 1; // opaque samples of a fresh layer
  let last = null;
  let checkAt = 0;
  let dead = false;

  function opaque() {
    const { width, height } = canvas;
    if (!width || !height) return 0;
    const data = g.getImageData(0, 0, width, height).data;
    let n = 0;
    for (let i = 3; i < data.length; i += 4 * 7) if (data[i] > 60) n++;
    return n;
  }

  function paint() {
    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
    canvas.width = w;
    canvas.height = h;
    const colour = GLOOP_COLOURS[(layers - left) % GLOOP_COLOURS.length];
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    const ready = images.filter((img) => img.complete && img.naturalWidth > 0);
    if (ready.length) {
      // one big splat per answer, flipped for the lower row like in the app
      const img = ready[(slot + (layers - left)) % ready.length];
      g.save();
      g.translate(w / 2, h / 2);
      g.scale(slot >= 2 ? -1 : 1, 1);
      g.drawImage(img, -w / 2, -h / 2, w, h);
      g.restore();
    } else {
      g.fillStyle = '#e9f3ff';
      g.beginPath();
      g.ellipse(w / 2, h / 2, w * 0.47, h * 0.44, 0, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        g.beginPath();
        g.arc(w / 2 + Math.cos(a) * w * 0.43, h / 2 + Math.sin(a) * h * 0.4, h * (0.07 + Math.random() * 0.06), 0, Math.PI * 2);
        g.fill();
      }
    }
    // colour the gloop, keeping the shading of the texture
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 0.72;
    g.fillStyle = colour;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    full = Math.max(1, opaque());
  }

  function point(ev) {
    const p = localPoint(ev, canvas);
    return {
      x: (p.x / Math.max(1, canvas.clientWidth)) * canvas.width,
      y: (p.y / Math.max(1, canvas.clientHeight)) * canvas.height,
    };
  }

  function wipe(from, to) {
    g.globalCompositeOperation = 'destination-out';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = canvas.height * 0.3;
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  }

  function check(force) {
    const now = Date.now();
    if (!force && now < checkAt) return;
    checkAt = now + 90;
    if (1 - opaque() / full < GLOOP_CLEAR) return;
    left--;
    onLayer(layers - left);
    if (left > 0) paint();
    else destroy();
  }

  canvas.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
    last = point(ev);
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!last || dead) return;
    const p = point(ev);
    wipe(last, p);
    last = p;
    check(false);
  });
  const end = () => { if (last && !dead) { last = null; check(true); } };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  function destroy() {
    if (dead) return;
    dead = true;
    canvas.remove();
  }

  // the answer needs its final size, and the textures a moment to load
  const raf = globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
  raf(() => { if (!dead) paint(); });
  for (const img of images) {
    if (!img.complete) img.addEventListener('load', () => { if (!dead && left === layers && !last) paint(); }, { once: true });
  }
  return { destroy, get left() { return left; } };
}

// Bombs that drift over `area` (and a little beyond its edges, as in the app)
// and bounce back. onTouch(index) is called when a finger lands on one; the
// bomb is gone after that.
// The app's bomb: seven pictures of it turning, shown for 0.12 s each while
// the widget itself is turned a step further (two rounds of the pictures to
// one full turn), with the spikes in one of five colours.
export const BOMB_FRAME_MS = 120;
export const BOMB_FRAMES = [0, 26, 52, 78, 104, 130, 155, 180, 206, 232, 258, 284, 310, 335]
  .map((rotation, i) => ({ sprite: `bomb_0${(i % 7) + 1}`, rotation }));
export const BOMB_COLOURS = [[0.957, 1, 0.298], [1, 0.608, 0.141], [1, 0.957, 0.588], [1, 0.82, 0.263], [0.863, 1, 0.443]];

export function createBombs({ area, count, h, art, onTouch }) {
  const layer = h('div', { class: 'kip-bombs' });
  area.appendChild(layer);
  const raf = globalThis.requestAnimationFrame || ((fn) => setTimeout(() => fn(Date.now()), 16));
  const caf = globalThis.cancelAnimationFrame || clearTimeout;
  let bombs = [];
  let frame = null;
  let before = 0;
  let stopped = false;

  for (let i = 0; i < count; i++) {
    const el = h('button', { class: 'kip-bomb', testid: `kip-bomb-${i}`, type: 'button', attrs: { 'aria-label': 'bomb' } });
    const face = h('span', { class: 'kip-bomb-face', attrs: { 'aria-hidden': 'true' } });
    const frames = art && art.has ? BOMB_FRAMES.map((f) => art.sprite(f.sprite)) : [];
    const drawn = frames.length > 0 && frames.every(Boolean);
    let sheet = null;
    if (drawn) {
      el.classList.add('art');
      face.style.visibility = 'hidden';
      tintedSheet(frames[0].url, BOMB_COLOURS[i % BOMB_COLOURS.length]).then((url) => {
        sheet = url || frames[0].url;
        face.style.visibility = '';
      });
    }
    el.appendChild(face);
    el.style.animationDelay = `${-(i * 0.37) % 1.76}s`;
    const start = BOMB_STARTS[i % BOMB_STARTS.length];
    const angle = (BOMB_DIRECTIONS[i % BOMB_DIRECTIONS.length] * Math.PI) / 180;
    // screen y grows downwards, the app's upwards
    const bomb = { el, fx: (start[0] + 1) / 2, fy: (1 - start[1]) / 2, vx: Math.cos(angle), vy: -Math.sin(angle), placed: false, shown: -1 };
    // the app's angles run anticlockwise
    bomb.turn = (k) => {
      if (!drawn || !sheet || k === bomb.shown) return;
      bomb.shown = k;
      Object.assign(face.style, spriteBackground({ ...frames[k], url: sheet }));
      face.style.rotate = `${-BOMB_FRAMES[k].rotation}deg`;
    };
    el.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (stopped) return;
      bombs = bombs.filter((b) => b !== bomb);
      el.remove();
      onTouch(i);
    });
    bombs.push(bomb);
    layer.appendChild(el);
  }

  function step(now) {
    frame = null;
    if (stopped) return;
    const dt = Math.min(0.05, before ? (now - before) / 1000 : 0);
    before = now;
    const size = bombs.length ? bombs[0].el.offsetWidth : 0;
    const w = Math.max(1, layer.clientWidth - size);
    const height = Math.max(1, layer.clientHeight - size);
    const speed = (size / BOMB_SIZE) * BOMB_SPEED; // px per second
    const k = Math.floor(now / BOMB_FRAME_MS) % BOMB_FRAMES.length;
    for (const b of bombs) {
      b.turn(k);
      if (!b.placed) { b.x = b.fx * w; b.y = b.fy * height; b.placed = true; }
      b.x += b.vx * speed * dt;
      b.y += b.vy * speed * dt;
      if (b.x < 0) { b.x = 0; b.vx = Math.abs(b.vx); } else if (b.x > w) { b.x = w; b.vx = -Math.abs(b.vx); }
      if (b.y < 0) { b.y = 0; b.vy = Math.abs(b.vy); } else if (b.y > height) { b.y = height; b.vy = -Math.abs(b.vy); }
      b.el.style.left = `${b.x.toFixed(1)}px`;
      b.el.style.top = `${b.y.toFixed(1)}px`;
    }
    if (bombs.length) frame = raf(step);
  }
  if (bombs.length) frame = raf(step);

  return {
    get left() { return bombs.length; },
    stop() {
      stopped = true;
      if (frame !== null) caf(frame);
      layer.remove();
    },
  };
}

// The crack that flashes where the ice was hit (the app's five-frame sprite).
export function tapCrack(host, h, art, ev) {
  const el = h('span', { class: 'kip-tapcrack', attrs: { 'aria-hidden': 'true' } });
  const p = ev && typeof ev.clientX === 'number' && (ev.clientX || ev.clientY) ? localPoint(ev, host) : null;
  el.style.left = p ? `${p.x}px` : '50%';
  el.style.top = p ? `${p.y}px` : '50%';
  host.appendChild(el);
  let i = 0;
  const next = () => {
    if (i >= TAP_FRAMES.length || !paintSprite(el, art, TAP_FRAMES[i])) { el.remove(); return; }
    i++;
    setTimeout(next, 45);
  };
  next();
}

// Shards flying off an answer when its ice breaks.
export function shatter(host, h, art) {
  const box = h('span', { class: 'kip-shards', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < 16; i++) {
    const s = h('span', { class: 'kip-shard' });
    if (paintSprite(s, art, 'ice_particle')) s.classList.add('art');
    const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.5;
    const dist = 90 + Math.random() * 160;
    s.style.setProperty('--dx', `${(Math.cos(angle) * dist).toFixed(0)}px`);
    s.style.setProperty('--dy', `${(Math.sin(angle) * dist + 120).toFixed(0)}px`);
    s.style.setProperty('--turn', `${(Math.random() * 540 - 270).toFixed(0)}deg`);
    s.style.left = `${8 + Math.random() * 84}%`;
    s.style.top = `${10 + Math.random() * 80}%`;
    box.appendChild(s);
  }
  host.appendChild(box);
  setTimeout(() => box.remove(), 800);
}

// A fuzzy critter sitting on a bitten-off piece of an answer.
export function nibbler(h, art, index, text) {
  const el = h('span', { class: 'kip-nibbler', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'kip-nibbled', text }));
  const bug = h('span', { class: 'kip-bug' });
  if (paintSprite(bug, art, BUGS[index % BUGS.length])) bug.classList.add('art');
  bug.style.animationDelay = `${-(index * 0.23) % 0.9}s`;
  el.appendChild(bug);
  return el;
}

// Calls fit() now and whenever the size of `root` changes (the screen is
// first laid out upright and only then turned). Returns a function to stop.
export function keepFitted(root, fit) {
  fit();
  if (typeof globalThis.ResizeObserver !== 'function') return () => {};
  const ro = new globalThis.ResizeObserver(() => fit());
  ro.observe(root);
  return () => ro.disconnect();
}

// Shrinks the font of an element until its text fits its box.
export function fitText(el, min = 9) {
  el.style.fontSize = '';
  const base = parseFloat(globalThis.getComputedStyle(el).fontSize) || 16;
  let size = base;
  for (let i = 0; i < 24 && size > min && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1); i++) {
    size = Math.max(min, size * 0.92);
    el.style.fontSize = `${size.toFixed(1)}px`;
  }
}
