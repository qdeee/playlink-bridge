// What game.js needs to run Knowledge is Power.

import { INTERFACE_VERSION, checkGameMessage } from './messages.js';
import { createMachine } from './machine.js';

export const def = Object.freeze({
  id: 'kip',
  storagePrefix: 'kip.',
  interfaceVersion: INTERFACE_VERSION,
  checkGameMessage,
  createMachine,
});
