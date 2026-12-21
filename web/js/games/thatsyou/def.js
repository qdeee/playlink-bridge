// What game.js needs to run That's You!.

import { INTERFACE_VERSION, checkGameMessage } from './messages.js';
import { createMachine } from './machine.js';

export const thatsyouDef = Object.freeze({
  id: 'thatsyou',
  storagePrefix: 'thatsyou.',
  interfaceVersion: INTERFACE_VERSION,
  checkGameMessage,
  createMachine,
});
