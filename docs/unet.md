# Frantics: the UNET protocol

*Frantics* (NapNok Games) does not use the Wish Studios protocol of the other
two games. Its phone app talks to the console with Unity's UNET: the
low-level transport (`NetworkTransport`, "LLAPI") and the HLAPI message
framing on top of it. It uses no networked objects, RPCs or synchronised
variables: only plain messages. Everything below was worked out from one
recorded session and checked by joining a real console with
`bridge/cmd/probe-frantics`. The Go implementation is `bridge/unet/`.

## Transport

UDP. The console listens on port **7655**; the phone sends from any port and
the console answers to that address and port. Still, it takes one player per
IP address: a second connection from an address already in the game is
accepted by the transport, but its hello is never answered (seen with two
pages behind one bridge). So the bridge gives each phone its own address, as
for the other two games.

All values are big-endian unless noted.

### System packets

They start with connection id `0000` and a type byte.

Each side numbers its connections from 1. The phone has one, but on the
console the second player is number 2 (seen in its first ping, `0002 0001`).
Pings and data packets have to name the console's number, or it ignores them.

| Type | Packet |
|---|---|
| 1, connect | `0000 01`, packet id (u16), session id (u16), then the fixed `0001 0000 0100 0300 8B8C60B5` |
| 3, disconnect | `0000 03 …`, the last byte is the reason; 10 means the connection settings were not accepted |
| 4, ping | `0000 04`, packet id, session id, the sender's connection number (u16), the other side's (u16), sender's clock in ms (u32), the other side's last clock value (u32), ms since that value arrived (u32), `0000`, the other side's session id (**u16 little-endian**) |

The phone sends connect requests until the console pings back with the
phone's session id in the last field: that ping is the acceptance. Both sides
then ping about every 1.5 s. The session id is random; packet ids count up on
every packet of either kind.

### Data packets

A 12-byte header: the receiver's connection number, packet id, sender's
session id, then the acknowledgement: a base (u16) and a 32-bit mask. Bit 31 of the mask is
message id `base − 31`, bit 0 is `base`. The base is the highest reliable id
received, rounded up to a multiple of 8, and never below 32.

Then transport messages:

- **reliable** (channel 0, ordered): `FF`, length, then message id (u16),
  channel, length, content. Each reliable message has its own `FF` wrapper; the
  console drops a connection whose packet holds two messages under one
  wrapper. Unacknowledged messages are sent again. A wrapped item whose channel
  byte is `FE` is a combined message: the real channel, a length, an order
  byte, then several length-prefixed messages.
- **unreliable** (channel 1, sequenced): channel, length, content. Used for the
  tilt and stick streams.

A length is one byte below `0x80`, else two bytes with the top bit set.
Content starts with an order byte (the low byte of the message id for reliable
messages, a counter for unreliable ones), followed by HLAPI messages.

## HLAPI messages

Each is a u16 payload length and a u16 type, **little-endian**, then the
payload. Strings are a little-endian u16 byte count and UTF-8.

A message that does not fit one packet is sent as type 17 fragments: payload
`00`, a u16 count, and up to 1368 bytes of the whole message; an empty
fragment with payload `01` closes it.

## Joining

1. Phone: `Ready` (type 35, empty) and a hello (type 25500): device id
   (string, a random UUID), `"MobilesV2"` (string), then the bytes `F9 4D F1`.
2. Console: `SpawnFinished` (type 12) twice, then a player record (type 25506)
   for every player, with their picture as JPEG.
3. Console: the scenes to load (type 25503): a u16 count, then for each its
   name (string) and three bools: loaded on top of the others, loading,
   started. The last one is what the phone shows. The phone answers with type
   25501: the same count and all the names. The first scene is `Cust`, the
   character creation; `Auction` comes on top of the game before it, and an
   answer that leaves out a name makes the console drop the phone.
4. Console: type 25504, then the lobby's state (type 111).

## Message types

`web/js/games/frantics/catalogue.js` lists every message, read from the app and
checked against a recorded session (every message in it decodes without a
byte left over).

- **Numbering.** A message type is the level id × 100 plus its index in the
  level. Indices 0–5 are shared by every level: vibrate, ready to play, skip,
  sabotage target, sabotage cooldown done, tilt calibration done. A level's own
  messages start at 6 (the lobby, `Cust`, has five before its state, so its
  state is index 11). Level ids are handed out by the console: seen so far are
  `Cust` 1, *Jog* 10, *Bouncy* 12, *Walk* 13, *Chu* 17 and *Final* 21.
- **Messages** are written field by field: `packed` is UNET's packed u32 (one
  byte below 241), `int32`, `half` and `bool` are little-endian, strings and
  byte arrays have a u16 length.
- **State** (each level's `…ClientState`) is sent as index–value pairs; the
  index is the property's position when the properties are sorted by name.
  `bool`, `byte` and enums take one byte, `int` and `float` four, a string has
  a presence byte, then a u16 length and UTF-8, an array a u16 count. A full
  state has `IsFullState` set, later ones carry only changed properties.
- **Screens.** A state's `UIState` picks what the phone shows: values 0–21 are
  shared screens (look at the TV, action button, movement, player choice and so
  on), values from 22 are the level's own.

Players of earlier connections stayed in the console's list, each sent to a
newly joined phone with a picture; when they are dropped is not known yet.
