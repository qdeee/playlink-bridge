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
the console answers to that address and port.

All values are big-endian unless noted.

### System packets

They start with connection id `0000` and a type byte.

| Type | Packet |
|---|---|
| 1, connect | `0000 01`, packet id (u16), session id (u16), then the fixed `0001 0000 0100 0300 8B8C60B5` |
| 3, disconnect | `0000 03 …`, the last byte is the reason; 10 means the connection settings were not accepted |
| 4, ping | `0000 04`, packet id, session id, `0001 0001`, sender's clock in ms (u32), the other side's last clock value (u32), ms since that value arrived (u32), `0000`, the other side's session id (**u16 little-endian**) |

The phone sends connect requests until the console pings back with the
phone's session id in the last field: that ping is the acceptance. Both sides
then ping about every 1.5 s. The session id is random; packet ids count up on
every packet of either kind.

### Data packets

A 12-byte header: connection id `0001`, packet id, sender's session id, then
the acknowledgement: a base (u16) and a 32-bit mask. Bit 31 of the mask is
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
3. Console: a screen switch (type 25503): u16, screen name (string), three
   more bytes. The phone answers with type 25501 and the same u16 and name.
   The first screen is `Cust`, the character creation.
4. Console: type 25504, then the lobby's state (type 111).

## Message types

Frantics' own messages are grouped per mini-game, each in a block of a hundred
types: for example the lobby uses 106–111, *Jog* 1000–1007, *Bouncy*
1200–1208, *Walk* 1300–1311, *Chu* 1700–1708 and the *Final* 2100–2109. In
each block the console sends its state as field–value pairs (type `x06`, and
111 in the lobby) and the phone sends taps, buttons and a tilt stream
(type `x07`, unreliable). Their payloads are not yet decoded.

Players of earlier connections stayed in the console's list, each sent to a
newly joined phone with a picture; when they are dropped is not known yet.
