// What game.js needs to run Knowledge is Power instead of That's You!.

import { INTERFACE_VERSION, checkGameMessage } from './messages.js';
import { createMachine } from './machine.js';

export const kipDef = Object.freeze({
  id: 'kip',
  storagePrefix: 'kip.',
  interfaceVersion: INTERFACE_VERSION,
  checkGameMessage,
  createMachine,
});
