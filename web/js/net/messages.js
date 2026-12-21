// Messages every PlayLink game shares: joining, the device, images and
// resources. Each game adds its own catalogue (js/games/<game>/messages.js).

export const DISCONNECT = Object.freeze({
  Default: 0, GameFull: 2, ConnectionFailed: 3, ConnectionRejected: 4, VersionDisparity: 5,
  OnlyOnePlayer: 6, ConnectionNotAllowed: 7,
});

export const IMG = Object.freeze({
  Unspecified: 0, PlayerDrawing: 1, PlayerPortrait: 2, DrawingCanvas: 3, MimicPhoto: 4, QuickDraw: 5,
});

export const REQUIREMENT = Object.freeze({ NoRequirement: 0, Required: 1, SafeToUnload: 2 });

export const RESPONSE = Object.freeze({
  NotSet: 0, AnswerIndex: 1, JokerConsumed: 2, ContinuePressed: 3, UsePicPressed: 4, TextAnswer: 5,
  PlayerName: 6, UGCDeclined: 7, PlayerCard: 8, StartButtonPressed: 9, DeviceInfo: 10,
  TopDrawerPhotoTaken: 11,
});

const int = (v) => Math.trunc(Number(v)) || 0;
const str = (v) => (v === undefined || v === null ? '' : String(v));

// Builders keep the exact field order of the original app.
export const build = {
  clientRequestPlayerId: (uid) => ({ TypeString: 'ClientRequestPlayerIDMessage', UID: str(uid) }),

  deviceInfo: (d) => ({
    TypeString: 'DeviceInfoMessage',
    Response: RESPONSE.DeviceInfo,
    DeviceSize: int(d.DeviceSize),
    DeviceOS: int(d.DeviceOS),
    DeviceModel: str(d.DeviceModel),
    DeviceType: str(d.DeviceType),
    DeviceUID: str(d.DeviceUID),
    DeviceOperatingSystem: str(d.DeviceOperatingSystem),
  }),

  clientDisconnect: () => ({ TypeString: 'ClientDisconnectMessage' }),

  continuePressed: () => ({ TypeString: 'ContinuePressedResponseMessage', Response: RESPONSE.ContinuePressed }),

  usePicPressed: () => ({ TypeString: 'UsePicPressedResponseMessage', Response: RESPONSE.UsePicPressed }),

  startGameButtonPressed: () => ({
    TypeString: 'StartGameButtonPressedResponseMessage', Response: RESPONSE.StartButtonPressed,
  }),

  trophyPhotoFX: (guid, usesFX) => ({ TypeString: 'TrophyPhotoFXInfoMessage', ImageGUID: str(guid), usesFX: !!usesFX }),

  trophyDrawingColouring: (guid, available, used) => ({
    TypeString: 'TrophyDrawingColouringInfoMessage',
    ImageGUID: str(guid),
    ColoursAvailable: int(available),
    ColoursUsed: int(used),
  }),

  imageTransfer: (transferId, guid, imgType) => ({
    TypeString: 'ClientImageResourceContentTransferMessage',
    TransferID: int(transferId),
    ImageGUID: str(guid),
    ImgType: int(imgType),
  }),

  requestResource: (guid) => ({ TypeString: 'RequestResourceMessage', ResourceGUID: str(guid) }),

  allResourcesReceived: (requirements) => ({
    TypeString: 'AllResourcesReceivedMessage',
    Requirements: requirements.map((r) => ({ GUID: str(r.GUID), Rqrmnt: int(r.Rqrmnt) })),
  }),
};
