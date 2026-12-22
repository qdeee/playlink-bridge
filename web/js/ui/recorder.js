// While the bridge records a session (#rec=1): sends it this page's log, adds
// what the player sees and taps to that log, and shows a small button that
// marks a moment as a bug. Marks are numbered, so a player can say "bug 3".

import { h } from '../util/dom.js';

export const REC = Object.freeze({ every: 1000, batch: 20, msgMax: 1000, keep: 2000, shown: 1200 });

// Lines waiting for the bridge; the oldest go when a lost connection lasts.
export function createLogQueue({ send, now = () => Date.now() }) {
  const queue = [];
  return {
    add(e) {
      queue.push({ t: e.t, level: e.level, msg: String(e.msg).slice(0, REC.msgMax) });
      if (queue.length > REC.keep) queue.shift();
    },
    flush() {
      while (queue.length && send(now(), queue.slice(0, REC.batch))) queue.splice(0, REC.batch);
    },
    get size() { return queue.length; },
  };
}

const viewName = (v) => (v ? v.screen + (v.variant ? ':' + v.variant : '') : '?');

// What was tapped, without any text of the page (names, answers).
function targetName(el) {
  const hit = el && el.closest ? el.closest('[data-testid], button') || el : el;
  if (!hit) return '?';
  return (hit.dataset && hit.dataset.testid) || (typeof hit.className === 'string' && hit.className) || hit.tagName || '?';
}

export function startRecorder({ game, log, doc = document, win = globalThis }) {
  const link = game.link || {};
  const q = createLogQueue({ send: (now, entries) => !!link.sendLog && link.sendLog(now, entries) });
  for (const e of log.entries()) q.add(e);
  log.on('entry', (e) => q.add(e));

  log.info(`recording; ${win.innerWidth}x${win.innerHeight} @${win.devicePixelRatio}, ${win.navigator && win.navigator.userAgent}`);
  let last = '';
  const seen = (v) => {
    const name = viewName(v);
    if (name !== last) log.info('view ' + name);
    last = name;
  };
  seen(game.view);
  game.on('view', seen);
  doc.addEventListener('visibilitychange', () => log.info('page ' + doc.visibilityState));
  doc.addEventListener('pointerdown', (e) => {
    log.debug(`tap ${targetName(e.target)} at ${Math.round(e.clientX)},${Math.round(e.clientY)}`);
  }, { capture: true, passive: true });

  let marks = 0;
  let timer = null;
  const button = h('button', {
    class: 'rec-mark', type: 'button', testid: 'rec-mark', text: 'bug',
    on: {
      click: () => {
        marks++;
        q.add({ t: Date.now(), level: 'mark', msg: `#${marks} on ${viewName(game.view)}` });
        q.flush();
        button.textContent = `#${marks}`;
        button.classList.add('marked');
        clearTimeout(timer);
        timer = setTimeout(() => {
          button.textContent = 'bug';
          button.classList.remove('marked');
        }, REC.shown);
      },
    },
  });
  doc.body.appendChild(button);
  setInterval(() => q.flush(), REC.every);
}
