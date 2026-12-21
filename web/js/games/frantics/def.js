// What game.js needs to run Frantics: its own protocol (UNET messages carried
// by the bridge) and its machine.

import { createFranticsProtocol } from './protocol.js';
import { createMachine } from './machine.js';
import { shrinkPhoto } from './photo.js';

export const def = Object.freeze({
  id: 'frantics',
  storagePrefix: 'frantics.',
  createProtocol: createFranticsProtocol,
  createMachine: (deps) => createMachine({ shrinkPhoto, ...deps }),
});
