# Knowledge is Power on the phone page

`page.js` is what the shared page knows of this game (texts, screens, art,
session definition). `messages.js` is the game's message catalogue,
`machine.js` turns the console's messages into views and the player's
choices into messages, `screens/` are its screens. `ui.js` holds the pieces
the screens share, `effects.js` the obstacles on the answers (ice, gloop,
bombs, nibblers), `art.js` reads the art the build unpacked from the app,
`fullscreen.js` asks for full screen and landscape where the browser can.

The numbers of the obstacles (taps, layers, counts, speeds) come from the
original app's constants; they are noted where they are used, in
`machine.js` and `effects.js`.
