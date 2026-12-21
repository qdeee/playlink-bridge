import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createBlobStore, createUploads, MAX_UPLOAD } from '../../../js/net/content.js';
import { createGameUploads } from '../../../js/games/thatsyou/uploads.js';

function fakeUrls() {
  let n = 0;
  const revoked = [];
  return {
    makeUrl: () => 'blob:test/' + (++n),
    revokeUrl: (u) => revoked.push(u),
    revoked,
  };
}

function fakeLink() {
  const sent = [];
  return {
    state: 'joined',
    sent,
    sendMsg: (m) => { sent.push(JSON.stringify(m)); return true; },
    sendContent: (tid, b) => { sent.push('bin:' + tid + ':' + b.length); return Promise.resolve(true); },
  };
}

test('upload sequences: what follows each picture', () => {
  const link = fakeLink();
  const store = createBlobStore({ ...fakeUrls() });
  let g = 0;
  const up = createGameUploads(createUploads({ getLink: () => link, store, random: () => 0.5, uuid: () => 'guid-' + (++g) }));
  const jpeg = new Uint8Array(10);
  const p = up.photo({ jpeg, usesFX: true, imgType: 3, usePic: true });
  assert.equal(p.guid, 'guid-1');
  assert.equal(p.transferId, 500500);
  up.drawing({ jpeg, coloursAvailable: 32766, coloursUsed: 2, imgType: 5 });
  up.portrait({ jpeg, usesFX: false, profile: { TypeString: 'ClientPlayerProfileMessage' } });
  up.photo({ jpeg, usesFX: false, imgType: 4 });
  assert.deepEqual(link.sent, [
    '{"TypeString":"ClientImageResourceContentTransferMessage","TransferID":500500,"ImageGUID":"guid-1","ImgType":3}',
    'bin:500500:10',
    '{"TypeString":"TrophyPhotoFXInfoMessage","ImageGUID":"guid-1","usesFX":true}',
    '{"TypeString":"UsePicPressedResponseMessage","Response":4}',
    '{"TypeString":"ClientImageResourceContentTransferMessage","TransferID":500501,"ImageGUID":"guid-2","ImgType":5}',
    'bin:500501:10',
    '{"TypeString":"TrophyDrawingColouringInfoMessage","ImageGUID":"guid-2","ColoursAvailable":32766,"ColoursUsed":2}',
    '{"TypeString":"ClientImageResourceContentTransferMessage","TransferID":500502,"ImageGUID":"guid-3","ImgType":2}',
    'bin:500502:10',
    '{"TypeString":"TrophyPhotoFXInfoMessage","ImageGUID":"guid-3","usesFX":false}',
    '{"TypeString":"ClientPlayerProfileMessage"}',
    '{"TypeString":"ClientImageResourceContentTransferMessage","TransferID":500503,"ImageGUID":"guid-4","ImgType":4}',
    'bin:500503:10',
    '{"TypeString":"TrophyPhotoFXInfoMessage","ImageGUID":"guid-4","usesFX":false}',
  ]);
  // own uploads are registered
  for (const k of ['guid-1', 'guid-2', 'guid-3', 'guid-4']) assert.ok(store.has(k));
  assert.ok(store.isOwn('guid-1'));
});

test('uploads over 128000 bytes, empty or offline are rejected', () => {
  const link = fakeLink();
  const store = createBlobStore({ ...fakeUrls() });
  const up = createGameUploads(createUploads({ getLink: () => link, store }));
  assert.equal(up.photo({ jpeg: new Uint8Array(MAX_UPLOAD + 1), usesFX: false, imgType: 4 }), null);
  assert.equal(up.photo({ jpeg: new Uint8Array(0), usesFX: false, imgType: 4 }), null);
  assert.equal(up.photo({ jpeg: null, usesFX: false, imgType: 4 }), null);
  assert.ok(up.photo({ jpeg: new Uint8Array(MAX_UPLOAD), usesFX: false, imgType: 4 }));
  link.state = 'closed';
  assert.equal(up.drawing({ jpeg: new Uint8Array(5), coloursAvailable: 0, coloursUsed: 0 }), null);
  assert.equal(link.sent.length, 3);
});
