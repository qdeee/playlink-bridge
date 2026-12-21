import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, findTestId, allTestIds, fire } from '../../ui/fakedom.mjs';
import { screenEnv } from '../../ui/screen-env.mjs';
import { EN as SHARED_EN } from '../../../js/i18n/en.js';
import { EN as THATSYOU_EN } from '../../../js/games/thatsyou/texts.js';
import { formatText } from '../../../js/i18n/i18n.js';
import * as card from '../../../js/games/thatsyou/screens/card.js';
import * as confirm from '../../../js/games/thatsyou/screens/confirm.js';
import * as qd from '../../../js/games/thatsyou/screens/quickdrawholding.js';
import * as joker from '../../../js/games/thatsyou/screens/joker.js';

const EN = { ...SHARED_EN, ...THATSYOU_EN };
const { t, ctxFor } = screenEnv(EN);

test('every demo of the profile and holding screens mounts and updates', () => {
  for (const mod of [card, confirm, qd, joker]) {
    for (const demo of mod.demos) {
      const document = installFakeDom();
      const ctx = ctxFor(document);
      const view = { screen: 'x', variant: demo.variant, data: demo.data, seq: 1 };
      const inst = mod.mount(ctx, view);
      assert.equal(typeof inst.update, 'function');
      inst.update(view);
      inst.unmount();
    }
  }
});

test('card: twelve cards, pick then confirm', () => {
  const document = installFakeDom();
  const ctx = ctxFor(document);
  card.mount(ctx, { screen: 'card', data: { cardId: null } });
  for (let i = 1; i <= 12; i++) assert.ok(findTestId(ctx.el, `card-${i}`), `card-${i}`);
  const ok = findTestId(ctx.el, 'card-confirm');
  assert.equal(ok.disabled, true);
  fire(findTestId(ctx.el, 'card-3'), 'click');
  assert.equal(ok.disabled, false);
  fire(findTestId(ctx.el, 'card-7'), 'click');
  fire(ok, 'click');
  fire(ok, 'click');
  assert.deepEqual(ctx.game.calls, [['profileCard', 'CARD_7']]);
});

test('card: pre-selected card from data', () => {
  const document = installFakeDom();
  const ctx = ctxFor(document);
  card.mount(ctx, { screen: 'card', data: { cardId: 'CARD_12' } });
  assert.equal(findTestId(ctx.el, 'card-12').getAttribute('aria-pressed'), 'true');
  assert.equal(card.cardNumber('CARD_13'), 0);
  assert.equal(card.cardNumber('CARD_1'), 1);
});

test('confirm: edit buttons and confirm', () => {
  const document = installFakeDom();
  const ctx = ctxFor(document);
  confirm.mount(ctx, { screen: 'confirm', data: { name: 'Alex', cardId: 'CARD_2', portraitUrl: 'blob:x' } });
  assert.ok(ctx.el.textContent.includes('Alex'));
  fire(findTestId(ctx.el, 'profile-edit-name'), 'click');
  fire(findTestId(ctx.el, 'profile-edit-card'), 'click');
  fire(findTestId(ctx.el, 'profile-edit-photo'), 'click');
  fire(findTestId(ctx.el, 'profile-confirm'), 'click');
  fire(findTestId(ctx.el, 'profile-confirm'), 'click');
  assert.deepEqual(ctx.game.calls, [['profileEdit', 'name'], ['profileEdit', 'card'], ['profileEdit', 'photo'], ['profileConfirm']]);
});

test('quickdraw holding: remaining text and late picture', () => {
  assert.equal(qd.remainingText(1, t), EN.DrawingsToGoMessage1);
  assert.equal(qd.remainingText(5, t), EN.DrawingsToGoMessage5);
  assert.equal(qd.remainingText(7, t), formatText(EN['port.remaining'], [7]));
  assert.equal(qd.remainingText(0, t), '');
  const document = installFakeDom();
  const ctx = ctxFor(document);
  qd.mount(ctx, { screen: 'quickdraw-holding', data: { imageGuid: 'g1', heading: 'H', description: 'D', remaining: 2, playerName: 'Sam' } });
  const imgs = () => { const out = []; const st = [ctx.el]; while (st.length) { const n = st.pop(); if (n.tagName === 'IMG') out.push(n); st.push(...n.childNodes); } return out; };
  assert.equal(imgs().length, 0);
  ctx.game.resources.urls.g1 = 'blob:g1';
  ctx.game.resources.fire('g1');
  assert.equal(imgs()[0].getAttribute('src'), 'blob:g1');
});

test('joker: singular and plural', () => {
  assert.equal(joker.jokerTitleKey(1, 2), 'JokerAddedMessage');
  assert.equal(joker.jokerTitleKey(0, 2), 'JokerAddedPluralMessage');
});

test('contract test ids are present', () => {
  const document = installFakeDom();
  const ids = (mod, view) => { const ctx = ctxFor(document); mod.mount(ctx, view); return allTestIds(ctx.el); };
  const cardIds = ids(card, { data: {} });
  assert.equal(cardIds.filter((x) => /^card-\d+$/.test(x)).length, 12);
  assert.ok(cardIds.includes('card-confirm'));
  assert.deepEqual(ids(confirm, { data: { name: 'a', cardId: 'CARD_1' } }).sort(), ['profile-confirm', 'profile-edit-card', 'profile-edit-name', 'profile-edit-photo']);
});
