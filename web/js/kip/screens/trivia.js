// Trivia question, laid out like the original app's answer screen: held
// sideways, a bar with the clock and the question on top, four big answers in
// two rows below. Other players' power plays put obstacles on the answers:
// ice that is smashed tap by tap, gloop that is wiped off, wandering bombs
// that must not be touched and nibblers sitting on some of the letters.

import { kt } from '../ui.js';
import { createGloop, createBombs, shatter, tapCrack, nibbler, fitText, createClock, keepFitted } from '../effects.js';

export const EXPLOSION_MS = 2000; // the app's BOMB_BLOCK_TIME
export const WRONG_LOCK_MS = 1000; // the app's OVERALL_BLOCK_TIME

const ANSWERS = ['Gnarls Barkley', 'MIA', 'MGMT', 'Daft Punk'].map((text, index) => ({ index, text, correct: index === 3 }));
const demo = (obstacles, finals = false) => ({
  key: 1, question: 'Who performed the song "Get Lucky", heard at many a party?', duration: 15, answers: ANSWERS, finals,
  obstacles: { ice: 0, gloop: 0, bombs: 0, nibblers: 0, ...obstacles },
});

export const demos = [
  { variant: '', data: demo({}) },
  { variant: 'ice', data: demo({ ice: 5 }) },
  { variant: 'gloop', data: demo({ gloop: 2 }) },
  { variant: 'bombs', data: demo({ bombs: 6 }) },
  { variant: 'nibblers', data: demo({ nibblers: 8 }) },
  { variant: 'all', data: demo({ ice: 5, gloop: 1, bombs: 6, nibblers: 8 }) },
  { variant: 'finals', data: demo({}, true) },
];

// Which letters of a text the nibblers sit on, as runs of two neighbours.
// `critters` is the app's number for the whole question (8 for one play); how
// it spreads them over the answers is not known, so they are split evenly and
// never eat more than about two thirds of an answer.
export function nibbledIndices(text, critters, random = Math.random) {
  const chars = Array.from(text);
  const letters = chars.map((c, i) => (c.trim() ? i : -1)).filter((i) => i >= 0);
  const limit = Math.min(Math.ceil(letters.length * 0.65), letters.length - 1);
  const bugs = Math.max(1, Math.ceil(critters / 4));
  const eaten = new Set();
  for (let b = 0; b < bugs && eaten.size < limit; b++) {
    const free = letters.filter((i) => !eaten.has(i));
    if (!free.length) break;
    const at = free[Math.floor(random() * free.length)];
    eaten.add(at);
    if (eaten.size < limit && chars[at + 1] && chars[at + 1].trim() && !eaten.has(at + 1)) eaten.add(at + 1);
  }
  return [...eaten].sort((a, b) => a - b);
}

// Ice picture (1 thin .. 5 thick) for the layers still on an answer.
export function iceStage(left, total) {
  return left <= 0 ? 0 : Math.max(1, Math.min(5, Math.ceil((left / Math.max(1, total)) * 5)));
}

export function mount(ctx, view) {
  const { h, el, game, assets } = ctx;
  const art = assets && assets.kip;
  const root = h('div', { class: 'kip-trivia' });
  el.appendChild(root);
  let key = null;
  let cleanup = () => {};

  function build(d) {
    cleanup();
    while (root.firstChild) root.removeChild(root.firstChild);
    const ob = d.obstacles || {};
    const stats = { bombs: 0, wrong: 0, iceTotal: ob.ice || 0, ice: [0, 0, 0, 0], gloopTotal: ob.gloop || 0, gloop: [0, 0, 0, 0] };
    const timers = new Set();
    const gloops = [];
    let chosen = null;
    let lockedUntil = 0;
    const later = (fn, ms) => {
      const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
      timers.add(id);
    };
    const hint = d.finals ? kt(ctx, 'finals')
      : ob.bombs ? kt(ctx, 'bombHint') : ob.gloop ? kt(ctx, 'gloopHint') : ob.ice ? kt(ctx, 'iceHint') : '';
    const note = h('p', { class: 'kip-note', attrs: { role: 'status' }, text: hint });
    const say = (text, ms) => {
      note.textContent = text;
      if (ms) later(() => { if (note.textContent === text) note.textContent = hint; }, ms);
    };
    if (hint) later(() => { if (note.textContent === hint) note.textContent = ''; }, 3500);
    const lock = (ms) => {
      lockedUntil = Date.now() + ms;
      area.classList.add('locked');
      later(() => area.classList.remove('locked'), ms);
    };
    const report = () => game.actions.kipTriviaStats(stats);

    const cells = (d.answers || []).slice(0, 4).map((a) => {
      const slot = a.index >= 0 && a.index < 4 ? a.index : 0;
      const eaten = ob.nibblers > 0 ? nibbledIndices(a.text, ob.nibblers) : [];
      const chars = Array.from(a.text);
      const parts = [];
      for (let i = 0, bug = slot; i < chars.length; i++) {
        if (!eaten.includes(i)) { parts.push(chars[i]); continue; }
        let run = chars[i];
        while (eaten.includes(i + 1)) run += chars[++i];
        parts.push(nibbler(h, art, bug++, run));
      }
      const label = h('span', { class: 'game-text kip-answer-text' }, ...parts);
      const ice = h('span', { class: 'kip-ice', attrs: { 'aria-hidden': 'true' } });
      const b = h('button', { class: 'kip-answer', testid: `kip-answer-${a.index}`, type: 'button' }, label, ice);
      const cell = { a, slot, b, label };

      const paint = () => {
        const left = stats.iceTotal - stats.ice[slot];
        const stage = iceStage(left, stats.iceTotal);
        ice.hidden = stage === 0;
        ice.dataset.stage = String(stage);
        b.classList.toggle('frozen', stage > 0);
        b.classList.toggle('selected', chosen === a.index);
      };
      cell.paint = paint;

      if (stats.gloopTotal > 0) {
        b.classList.add('gooey');
        gloops.push(createGloop({
          host: b, layers: stats.gloopTotal, art, slot,
          onLayer: (cleared) => {
            stats.gloop[slot] = cleared;
            if (cleared >= stats.gloopTotal) b.classList.remove('gooey');
            report();
          },
        }));
      }

      b.addEventListener('click', (ev) => {
        if (chosen !== null || Date.now() < lockedUntil) return;
        if (stats.gloop[slot] < stats.gloopTotal) return; // still covered: wipe first
        if (stats.ice[slot] < stats.iceTotal) {
          stats.ice[slot]++;
          tapCrack(b, h, art, ev);
          b.classList.remove('cracked');
          void b.offsetWidth;
          b.classList.add('cracked');
          if (stats.ice[slot] >= stats.iceTotal) shatter(b, h, art);
          report();
          paint();
          return;
        }
        if (d.finals && !a.correct) {
          stats.wrong++;
          report();
          b.classList.add('rejected');
          later(() => b.classList.remove('rejected'), WRONG_LOCK_MS);
          say(kt(ctx, 'wrong'), WRONG_LOCK_MS);
          lock(WRONG_LOCK_MS);
          return;
        }
        chosen = a.index;
        if (!a.correct) stats.wrong++; // the app counts a wrong pick outside the finale too
        for (const c of cells) { c.b.disabled = true; c.paint(); }
        bombs.stop();
        for (const gl of gloops) gl.destroy();
        say(kt(ctx, 'locked'));
        game.actions.kipTriviaAnswer(a.index, stats);
      });
      return cell;
    });

    const grid = h('div', { class: 'kip-answers' }, ...cells.map((c) => c.b));
    const blast = h('div', { class: 'kip-explosion', attrs: { 'aria-hidden': 'true' } }, h('span', { text: kt(ctx, 'boom') }));
    blast.hidden = true;
    const area = h('div', { class: 'kip-answer-area' }, grid, blast);
    const bombs = createBombs({
      area, count: ob.bombs || 0, h, art,
      onTouch: () => {
        if (chosen !== null) return;
        stats.bombs++;
        report();
        blast.hidden = false;
        blast.classList.remove('go');
        void blast.offsetWidth;
        blast.classList.add('go');
        later(() => { blast.hidden = true; }, EXPLOSION_MS);
        lock(EXPLOSION_MS);
      },
    });

    const timer = createClock(h, d.duration);
    const clock = timer.el;
    const question = h('h2', { class: 'kip-question game-text', text: d.question || '' });

    root.append(h('div', { class: 'kip-topbar' }, clock, question), area, note);
    for (const c of cells) c.paint();
    const fit = () => {
      fitText(question);
      for (const c of cells) fitText(c.label);
    };
    const unfit = keepFitted(root, fit);
    if (globalThis.document && globalThis.document.fonts && globalThis.document.fonts.ready) globalThis.document.fonts.ready.then(fit).catch(() => {});
    report();
    cleanup = () => {
      for (const id of timers) clearTimeout(id);
      timers.clear();
      timer.stop();
      unfit();
      bombs.stop();
      for (const gl of gloops) gl.destroy();
    };
  }

  function update(v) {
    const d = (v && v.data) || {};
    if (d.key !== key) {
      key = d.key;
      build(d);
    }
  }
  update(view);
  return { update, unmount() { cleanup(); } };
}
