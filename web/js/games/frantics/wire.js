// Frantics messages on the page. The bridge passes each UNET message as one
// binary transfer: u16 payload length, u16 type, payload (little-endian), see
// docs/unet.md. This module builds and reads those frames, the fields of the
// game's messages and the game's synchronised states, all driven by the
// catalogue read from the app (catalogue.js).

import { CATALOGUE } from './catalogue.js';

// Transfer ids between the page and the bridge (bridge/unet_link.go).
export const TRANSFER = Object.freeze({ reliable: 1, unreliable: 2 });

// Messages of the Frantics framework itself, outside the levels.
export const TYPE = Object.freeze({
  ready: 35, // phone -> console, empty
  spawnFinished: 12,
  hello: 25500, // phone -> console: device id, client kind, build number
  screenLoaded: 25501, // phone -> console: echoes a screen switch
  screen: 25503, // console -> phone: switch to a named level
  screenGo: 25504,
  playerData: 25506, // console -> phone: one player's profile and picture
});

// What the app says about itself in its hello: its SKU and build number.
export const CLIENT_KIND = 'MobilesV2';
export const CLIENT_BUILD = 22241;

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: false });

export function frame(type, payload = new Uint8Array(0)) {
  const out = new Uint8Array(4 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, payload.length, true);
  dv.setUint16(2, type, true);
  out.set(payload, 4);
  return out;
}

// -> { type, payload } or null when the frame is not one whole message.
export function unframe(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(0, true) + 4 !== bytes.length) return null;
  return { type: dv.getUint16(2, true), payload: bytes.subarray(4) };
}

// ---------------------------------------------------------------- writer

export class Writer {
  constructor() {
    this.parts = [];
    this.length = 0;
  }

  bytes(b) {
    this.parts.push(b);
    this.length += b.length;
    return this;
  }

  u8(v) { return this.bytes(Uint8Array.of(v & 0xff)); }

  u16(v) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    return this.bytes(b);
  }

  int32(v) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, true);
    return this.bytes(b);
  }

  float(v) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, v, true);
    return this.bytes(b);
  }

  bool(v) { return this.u8(v ? 1 : 0); }

  half(v) { return this.u16(toHalf(v)); }

  // UNET's packed unsigned int.
  packed(v) {
    const n = Math.max(0, Math.trunc(Number(v) || 0)) >>> 0;
    if (n <= 240) return this.u8(n);
    if (n <= 2287) return this.bytes(Uint8Array.of(((n - 240) >> 8) + 241, (n - 240) & 0xff));
    if (n <= 67823) return this.bytes(Uint8Array.of(249, (n - 2288) >> 8, (n - 2288) & 0xff));
    if (n <= 0xffffff) return this.bytes(Uint8Array.of(250, n & 0xff, (n >> 8) & 0xff, n >> 16));
    return this.bytes(Uint8Array.of(251, n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24));
  }

  string(s) {
    const b = utf8.encode(String(s || ''));
    return this.u16(b.length).bytes(b);
  }

  blob(b) { return this.u16(b.length).bytes(b); }

  vector2(v) { return this.float(v && v.x || 0).float(v && v.y || 0); }

  done() {
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

// ---------------------------------------------------------------- reader

export class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.o = 0;
  }

  get left() { return this.b.length - this.o; }

  need(n) {
    if (this.o + n > this.b.length) throw new RangeError('message too short');
  }

  u8() { this.need(1); return this.b[this.o++]; }

  u16() { this.need(2); const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }

  int32() { this.need(4); const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }

  float() { this.need(4); const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }

  bool() { return this.u8() !== 0; }

  half() { return fromHalf(this.u16()); }

  packed() {
    const a = this.u8();
    if (a <= 240) return a;
    if (a <= 248) return 240 + 256 * (a - 241) + this.u8();
    if (a === 249) { const b = this.u8(); return 2288 + 256 * b + this.u8(); }
    const n = a === 250 ? 3 : 4;
    let v = 0;
    for (let i = 0; i < n; i++) v += this.u8() * 2 ** (8 * i);
    return v;
  }

  take(n) { this.need(n); const v = this.b.subarray(this.o, this.o + n); this.o += n; return v; }

  string() { return fromUtf8.decode(this.take(this.u16())); }

  blob() { return this.take(this.u16()).slice(); }

  vector2() { return { x: this.float(), y: this.float() }; }
}

export function toHalf(v) {
  const f = new Float32Array(1);
  const u = new Uint32Array(f.buffer);
  f[0] = Number(v) || 0;
  const x = u[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp >= 31) return sign | 0x7c00;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

export function fromHalf(h) {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * 2 ** -14 * (mant / 1024);
  if (exp === 31) return mant ? NaN : sign * Infinity;
  return sign * 2 ** (exp - 15) * (1 + mant / 1024);
}

// ---------------------------------------------------------------- messages

const WRITE = {
  packed: (w, v) => w.packed(v),
  int32: (w, v) => w.int32(Math.trunc(Number(v) || 0)),
  bool: (w, v) => w.bool(v),
  half: (w, v) => w.half(v),
  string: (w, v) => w.string(v),
  bytes: (w, v) => w.blob(v instanceof Uint8Array ? v : new Uint8Array(0)),
  Vector2: (w, v) => w.vector2(v),
  'int64[]': (w, v) => { w.u16(0); },
};

const READ = {
  packed: (r) => r.packed(),
  int32: (r) => r.int32(),
  bool: (r) => r.bool(),
  half: (r) => r.half(),
  string: (r) => r.string(),
  bytes: (r) => r.blob(),
  Vector2: (r) => r.vector2(),
  'int64[]': (r) => {
    const n = r.u16();
    const out = [];
    for (let i = 0; i < n; i++) out.push(Number(new DataView(r.take(8).slice().buffer).getBigInt64(0, true)));
    return out;
  },
};

// The fields of a message class, or null when the catalogue does not know it.
export function fieldsOf(name) {
  const f = CATALOGUE.messages[name];
  return Array.isArray(f) ? f : null;
}

export function encodeFields(name, values = {}) {
  const w = new Writer();
  for (const [field, kind] of fieldsOf(name) || []) WRITE[kind](w, values[field]);
  return w.done();
}

export function decodeFields(name, payload) {
  const r = new Reader(payload);
  const out = {};
  for (const [field, kind] of fieldsOf(name) || []) out[field] = READ[kind](r);
  return out;
}

// ---------------------------------------------------------------- states

const STATE_READ = {
  bool: (r) => r.bool(),
  byte: (r) => r.u8(),
  enum: (r) => r.u8(),
  int: (r) => r.int32(),
  float: (r) => r.float(),
  string: (r) => (r.u8() ? r.string() : null),
  'string[]': (r) => Array.from({ length: r.u16() }, () => r.string()),
  'byte[]': (r) => Array.from(r.take(r.u16())),
};

// Applies one state message of class stateName to `into`; returns the names
// of the properties it changed. Throws on a message the catalogue cannot read.
export function applyState(stateName, payload, into) {
  const props = CATALOGUE.states[stateName];
  if (!props) throw new Error('unknown state ' + stateName);
  const r = new Reader(payload);
  const changed = [];
  while (r.left > 0) {
    const i = r.u8();
    if (i >= props.length) throw new RangeError(stateName + ': property ' + i);
    const [name, kind] = props[i];
    into[name] = STATE_READ[kind](r);
    changed.push(name);
  }
  return changed;
}

// ---------------------------------------------------------------- framework

// The console's record of one player.
export function decodePlayerData(payload) {
  const r = new Reader(payload);
  const p = {
    guid: r.string(),
    avatarId: r.int32(),
    colorId: r.int32(),
    photo: r.blob(),
    deleted: r.bool(),
    reinit: r.bool(),
    name: r.string(),
  };
  r.string(); // SKU of the console's build
  r.int32(); // its build number
  r.bool();
  p.isAI = r.bool();
  return p;
}

// The scenes the console wants loaded, the one to show last: an auction, for
// one, comes on top of the game before it. The answer names all of them.
export function decodeScreen(payload) {
  const r = new Reader(payload);
  const scenes = [];
  for (let n = r.u16(); n > 0; n--) {
    const name = r.string();
    r.u8(); // loaded on top of the others
    scenes.push({ name, loading: r.u8() !== 0 });
    r.u8(); // started
  }
  const echo = new Writer().u16(scenes.length);
  for (const x of scenes) echo.string(x.name);
  const top = scenes[scenes.length - 1] || { name: '', loading: false };
  return { name: top.name, loading: top.loading, names: scenes.map((x) => x.name), echo: echo.done() };
}

export function encodeHello(deviceId) {
  return new Writer().string(deviceId).string(CLIENT_KIND).packed(CLIENT_BUILD).done();
}
