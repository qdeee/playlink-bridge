#!/usr/bin/env node
// Prints a recorded session (RECORD=1 ./run.sh ...) as readable lines, with
// Frantics' messages decoded by the page's own catalogue.
//
//   node scripts/session.mjs [file.jsonl]     default: the newest recording
//     --marks[=15]   only the seconds around each bug mark
//     --all          also the tilt stream, which is left out otherwise
//     --uid=<text>   only the phone whose id contains the text

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRANSFER, TYPE, decodeFields, applyState, decodePlayerData, decodeScreen } from '../web/js/games/frantics/wire.js';
import { nameAt, stateClassOf } from '../web/js/games/frantics/protocol.js';

const FOLDER = fileURLToPath(new URL('../work/sessions', import.meta.url));

function short(v) {
  return JSON.stringify(v, (key, x) => {
    if (x instanceof Uint8Array) return x.length > 24 ? `<${x.length} bytes>` : Buffer.from(x).toString('hex');
    if (typeof x === 'string' && x.length > 200) return x.slice(0, 200) + '...';
    if (typeof x === 'number' && !Number.isInteger(x)) return Math.round(x * 1000) / 1000;
    return x;
  });
}

// Follows each phone's level switches, as the page does, to name messages.
export function createDecoder() {
  const phones = new Map();
  return (l) => {
    if (l.json) {
      const { TypeString, ...rest } = l.json;
      return `${TypeString || '?'} ${short(rest)}`;
    }
    const bytes = Uint8Array.from(Buffer.from(l.hex || '', 'hex'));
    if (l.type === undefined) return `content ${l.id} (${bytes.length} bytes)`;
    if (!phones.has(l.uid)) phones.set(l.uid, { level: null, ids: new Map() });
    const p = phones.get(l.uid);
    try {
      if (l.type === TYPE.screen) {
        p.level = decodeScreen(bytes).name;
        return `=== LEVEL ${p.level} ===`;
      }
      if (l.type === TYPE.playerData) return `PlayerData ${short(decodePlayerData(bytes))}`;
      const framework = Object.keys(TYPE).find((k) => TYPE[k] === l.type);
      if (framework) return `${framework} (${bytes.length} bytes)`;
      const id = Math.floor(l.type / 100);
      if (l.kind === 'down' && p.level && !p.ids.has(id) && ![...p.ids.values()].includes(p.level)) p.ids.set(id, p.level);
      const level = p.ids.get(id);
      const name = level && nameAt(level, l.type % 100);
      if (!name) return `type ${l.type} ${short(bytes)}`;
      if (name !== stateClassOf(level)) return `${level}.${name} ${short(decodeFields(name, bytes))}`;
      const s = {};
      applyState(name, bytes, s);
      return `${level} state ${short(s)}`;
    } catch (e) {
      return `type ${l.type}: cannot decode (${e.message}) ${Buffer.from(bytes).toString('hex')}`;
    }
  };
}

const ARROW = { up: '->', down: '<-', log: '  ', bridge: '##', mark: '!!' };

export function render(text, { marks = 0, all = false, uid = '' } = {}) {
  const decode = createDecoder();
  const out = [];
  for (const raw of text.split('\n')) {
    if (!raw) continue;
    let l;
    try { l = JSON.parse(raw); } catch { continue; } // cut off by a crash
    const body = l.kind === 'up' || l.kind === 'down' ? decode(l)
      : l.kind === 'mark' ? `BUG ${l.msg}`
        : `${l.level ? l.level + ' ' : ''}${l.msg}`;
    if (uid && !(l.uid || '').includes(uid)) continue;
    if (!all && l.kind === 'up' && l.type !== undefined && l.id === TRANSFER.unreliable) continue;
    out.push({ at: Date.parse(l.time), kind: l.kind, line: `${l.time.slice(11, 23)} ${(l.uid || '').slice(0, 6)} ${ARROW[l.kind] || '??'} ${body}` });
  }
  out.sort((a, b) => a.at - b.at); // the phones' lines arrive up to a second late
  const stops = out.filter((l) => l.kind === 'mark').map((l) => l.at);
  return out.filter((l) => !marks || stops.some((t) => Math.abs(l.at - t) <= marks * 1000)).map((l) => l.line);
}

function newest() {
  let files = [];
  try { files = readdirSync(FOLDER).filter((f) => f.endsWith('.jsonl')).map((f) => join(FOLDER, f)); } catch { /* none yet */ }
  return files.sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).pop();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name) => args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  const value = (name) => (opt(name) || '').split('=')[1] || '';
  const file = args.find((a) => !a.startsWith('--')) || newest();
  if (!file) {
    console.error(`no recordings in ${FOLDER}: start the bridge with RECORD=1 ./run.sh ...`);
    process.exit(1);
  }
  process.stdout.on('error', () => process.exit(0)); // piped into head
  console.log(`# ${file}`);
  for (const line of render(readFileSync(file, 'utf8'), {
    marks: opt('marks') ? Number(value('marks')) || 15 : 0, all: !!opt('all'), uid: value('uid'),
  })) console.log(line);
}
