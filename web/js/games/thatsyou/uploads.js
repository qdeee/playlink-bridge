// That's You!'s upload sequences, on top of the shared image upload
// (net/content.js): what follows the picture on the wire.

import { build, IMG } from './messages.js';

export function createGameUploads(uploads) {
  // Photo: header -> binary -> TrophyPhotoFXInfoMessage -> (usePic) UsePicPressedResponseMessage.
  function photo({ jpeg, usesFX, imgType, usePic = false }) {
    const up = uploads.image(jpeg, imgType);
    if (!up) return null;
    up.link.sendMsg(build.trophyPhotoFX(up.guid, usesFX));
    if (usePic) up.link.sendMsg(build.usePicPressed());
    return up;
  }

  // Drawing: header -> binary -> TrophyDrawingColouringInfoMessage.
  function drawing({ jpeg, coloursAvailable, coloursUsed, imgType = IMG.PlayerDrawing }) {
    const up = uploads.image(jpeg, imgType);
    if (!up) return null;
    up.link.sendMsg(build.trophyDrawingColouring(up.guid, coloursAvailable, coloursUsed));
    return up;
  }

  // Profile: portrait (ImgType 2) -> TrophyPhotoFXInfoMessage -> ClientPlayerProfileMessage.
  function portrait({ jpeg, usesFX, profile }) {
    const up = uploads.image(jpeg, IMG.PlayerPortrait);
    if (!up) return null;
    up.link.sendMsg(build.trophyPhotoFX(up.guid, usesFX));
    up.link.sendMsg(profile);
    return up;
  }

  return { photo, drawing, portrait };
}
