# That's You! on the phone page

`page.js` is what the shared page knows of this game (texts, screens, art,
session definition). `messages.js` is the game's message catalogue,
`machine.js` turns the console's messages into views and the player's
choices into messages, `uploads.js` holds what follows each picture on the
wire, `screens/`, `components/` and `draw/` are its screens.

Notes on the view machine:

- Each choice in the answer view has an extra `value` field. It holds the AnswerIndex that is sent when the choice is picked.
- Forced sends (`SendDrawing`, `SendQuickDrawDrawing`, `SendMimicThisPhoto`) wait up to 5 s for the draft provider. The view switches to holding look-at-tv only if no newer view has arrived in the meantime.
- `profileEdit('name')` follows 5.6 exactly: it goes through card and selfie again rather than straight back to confirm.
