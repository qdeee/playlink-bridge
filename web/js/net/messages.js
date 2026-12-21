// Messages every PlayLink game shares: joining, the device, images and
// resources. Each game adds its own catalogue (js/games/<game>/messages.js).

export const DISCONNECT = Object.freeze({
  Default: 0, GameFull: 2, ConnectionFailed: 3, ConnectionRejected: 4, VersionDisparity: 5,
  OnlyOnePlayer: 6, ConnectionNotAllowed: 7,
});

export const REQUIREMENT = Object.freeze({ NoRequirement: 0, Required: 1, SafeToUnload: 2 });

// Response codes of the answers both games send (a game adds its own).
export const RESPONSE = Object.freeze({ ContinuePressed: 3, StartButtonPressed: 9, DeviceInfo: 10 });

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

  startGameButtonPressed: () => ({
    TypeString: 'StartGameButtonPressedResponseMessage', Response: RESPONSE.StartButtonPressed,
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
