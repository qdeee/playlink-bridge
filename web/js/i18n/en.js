// Built-in English wording for the keys both games use (each game adds its
// own in js/games/<game>/texts.js). Our own text, written
// for this port: the app's original strings are only used at run time when the
// build put them into i18n/<code>.json. Keys keep the app's spelling so the
// extracted files override these. `port.*` keys are texts the app never had.

export const EN = {
  // connect and lobby
  JoinPS4ButtonLabel: 'PLAY',
  JoinedGameMessage: "YOU'RE IN",
  WaitForGameStartInstruction: 'Hang on, the game will start soon',
  ConnectionWarning_NoGameMessage: 'Could not reach the game',
  ConnectionWarning_NoGameInstruction: 'Make sure this phone is on the same Wi-Fi as the computer running the game, then scan the code again',
  ConnectionWarning_CloseButtonLabel: 'CLOSE',

  // profile
  EnterNameTitle: 'WHAT IS YOUR NAME?',
  TakePhotoTitle: 'SNAP A SELFIE',
  CropPhotoButtonLabel: 'CROP',
  RetakePhotoButtonLabel: 'TRY AGAIN',

  // generic popup buttons
  PopupConfirmButtonLabel: 'OK',
  PopupCancelButtonLabel: 'STAY',
  PopupLeaveButtonLabel: 'LEAVE',
  PopupRejoinButtonLabel: 'JOIN AGAIN',
  PopupYesButtonLabel: 'YES',
  PopupNoButtonLabel: 'NO',
  LeavePartyGamePopupMessage: 'Leave this game?',

  // holding screens
  LookAtTvInstruction: 'EYES ON THE TV',
  OtherPersonTakingPhotoMessage: '{0} IS TAKING SOMEONE\'S PICTURE',
  OtherPersonTakingPhotoInstruction: 'Strike a pose that fits the topic on the TV',
  WaitForNextQuestionInstruction: 'You are back in. You will join again with the next question',
  PausedTitle: 'GAME PAUSED',
  PausedMessage: 'The game is on hold for a moment',
  PartyContinueButtonLabel: 'NEXT',
  PartyReadyToStartMessage: 'IS EVERYONE READY?',


  // refusal and disconnect popups
  GameFullPopupMessage: 'There is no free seat in this game',
  GameFullPopupDismissButtonLabel: 'OK',
  VersionDisparityPopupMessage: 'This page and the game do not match. Reload the page or update the game',
  VersionDisparityPopupDismissButtonLabel: 'OK',
  OnlyOnePlayerOnlineMessage: 'This game allows only one connected player',
  OnlyOnePlayerOnlineButtonLabel: 'OK',
  GameStartedPopupMessage: 'This game is already running and cannot take new players right now',
  GameStartedPopupDismissButtonLabel: 'OK',
  ConnectionFailedPopupMessage: 'The connection to the game was lost. Check the Wi-Fi and scan the code again',
  ConnectionFailedPopupDismissButtonLabel: 'OK',
  DisconnectedPopup_Heading: 'Connection lost',
  DisconnectedPopup_Explanation: 'A weak Wi-Fi signal can cause this.{n}{n}Try to connect again.',
  DisconnectedPopup_Reconnect: 'CONNECT AGAIN',
  DisconnectedPopup_Close: 'CLOSE',

  // camera effects (names shown on the effect buttons)
  CameraEffectName_None: 'PLAIN',
  CameraEffectName_Mirror: 'MIRROR',
  CameraEffectName_Warp: 'WOBBLE',
  CameraEffectName_Shrink: 'TINY',
  CameraEffectName_Stretch: 'TALL',
  CameraEffectName_Kaleidoscope: 'KALEIDOSCOPE',
  CameraEffectName_Bulge: 'BULGE',
  CameraEffectName_Twist: 'SWIRL',
  CameraEffectName_V2Mirror: 'TWINS',
  CameraEffectName_Square: 'BLOCKS',
  CameraEffectName_Grid: 'TILES',
  CameraEffectName_Hourglass: 'PINCH',

  // hints used by the play screens
  Tutorial_TakePhoto_Sendable_Title: 'HAPPY WITH IT?',
  Tutorial_TakePhoto_Sendable_Instructions: 'Flick the photo up or press the tick to send it',
  Tutorial_TakePhoto_Selfie_Sendable_Title: 'LOOKING GOOD?',
  Tutorial_TakePhoto_Selfie_Sendable_Instructions: 'Flick the selfie up or press the tick to keep it',

  // port-only texts
  'port.getReady': 'GET READY!',
  'port.subtitle': 'Phone controller',
  'port.scanQr': 'Scan the code on the TV with your camera app to join',
  'port.rejoin': 'JOIN AGAIN',
  'port.rejoinHelp': 'Join the game you played last, or scan the code on the TV',
  'port.connecting': 'Connecting...',
  'port.waiting': 'Waiting for the game to let you in...',
  'port.reconnecting': 'Reconnecting...',
  'port.reconnectingHelp': 'Keep this page open',
  'port.replaced': 'You joined from another tab or window. This page is no longer connected',
  'port.shutdown': 'The game was closed',
  'port.noAddress': 'No address left for one more player',
  'port.noAddressHelp': 'The computer that runs the bridge needs another IP address. Ask whoever started it',
  'port.noCamera': 'No camera available. A placeholder picture is used instead',
  'port.confirm': 'DONE',
  'port.next': 'NEXT',
  'port.guest': 'Play as a guest',
  'port.namePlaceholder': 'Your name',
  'port.leave': 'Leave game',
  'port.rotate': 'Turn your phone upright',
  'port.badConnection': 'Weak connection',
  'port.loadError': 'The page could not start',
  'port.loadErrorHelp': 'Reload the page. If this keeps happening, the page files are incomplete',
  'port.screenError': 'This screen could not be shown',
  'port.otherChoosing': 'Another player is choosing',
  'port.wait': 'Please wait',
  'port.holdToStart': 'Press and hold to start',
  'port.start': 'START',
  'port.ok': 'OK',
  'port.close': 'CLOSE',
  'port.reconnect': 'CONNECT AGAIN',
  'port.debugLog': 'Log',
  'port.demoIndex': 'Demo screens',
};
