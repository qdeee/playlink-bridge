# Frantics on the phone page

Frantics speaks Unity's UNET, not the Wish Studios JSON of the other two
games. The bridge only carries its messages (one binary transfer per
message, see `bridge/unet_link.go`); this folder builds and reads them.

- `catalogue.js`: every message, state and screen state of the game, read
  from the app (see `docs/unet.md`).
- `wire.js`: message frames, field encodings, synchronised states, the
  framework's own messages (hello, level switch, player records).
- `protocol.js`: joins the game, follows level switches, learns each level's
  message numbers, hands messages to the machine.
- `machine.js`: picks the view from the level state's `UIState` and turns
  the player's input into messages.
- `screens/play.js`: the controller (button, swipe, launcher, tilt, player
  choice). The profile uses the shared name and selfie screens.

Plain look only so far: the app's art is not unpacked yet.
