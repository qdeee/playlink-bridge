// Our own wording for the Frantics screens, in English and Russian. Like the
// other games' texts.js, the one kind of source file allowed to hold
// non-ASCII text (see test/lint).

export const EN = {
  lookAtTv: 'Look at the TV',
  waitOthers: 'Waiting for the others',
  intro: 'Get ready',
  win: 'You won!',
  lose: 'Not this time',
  dead: 'You are out',
  customize: 'SHAKE',
  customizeHelp: 'Shake the phone to get out of the box. No luck? Tap the button instead, again and again',
  everybodyReady: 'EVERYBODY\'S IN',
  everybodyHelp: 'Press when every player has joined',
  ready: 'READY',
  skip: 'SKIP',
  press: 'PRESS',
  swipe: 'Swipe here',
  launch: 'Pull back and let go',
  tilt: 'Tilt the phone',
  tiltStart: 'START TILT',
  calibrate: 'Hold the phone flat, then tap',
  calibrateButton: 'CALIBRATED',
  choose: 'Choose a player',
  timer: 'Wait for it',
  coins: 'Not enough coins',
  bid: 'BID',
  unknown: 'Screen',
};

export const RU = {
  lookAtTv: 'Смотри на экран',
  waitOthers: 'Ждём остальных',
  intro: 'Приготовься',
  win: 'Победа!',
  lose: 'В этот раз нет',
  dead: 'Ты выбыл',
  customize: 'ТРЯСТИ',
  customizeHelp: 'Потряси телефон, чтобы выбраться из ящика. Не выходит — жми кнопку, много раз',
  everybodyReady: 'ВСЕ В СБОРЕ',
  everybodyHelp: 'Нажми, когда подключатся все игроки',
  ready: 'ГОТОВ',
  skip: 'ПРОПУСТИТЬ',
  press: 'ЖМИ',
  swipe: 'Свайпни здесь',
  launch: 'Оттяни и отпусти',
  tilt: 'Наклоняй телефон',
  tiltStart: 'ВКЛЮЧИТЬ НАКЛОН',
  calibrate: 'Держи телефон ровно и нажми',
  calibrateButton: 'ГОТОВО',
  choose: 'Выбери игрока',
  timer: 'Подожди',
  coins: 'Не хватает монет',
  bid: 'СТАВКА',
  unknown: 'Экран',
};

export function pickTexts(locale) {
  return String(locale || '').toLowerCase().startsWith('ru') ? RU : EN;
}

// Texts the shared screens ask for by key (see i18n.js).
export const TEXTS = {
  en: { 'port.title': 'Frantics' },
};
