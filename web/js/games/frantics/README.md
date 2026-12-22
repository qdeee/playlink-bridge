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
- `screens/play.js`: the controller (button, swipe, launcher, tilt, arena
  map, player choice) and the screens single levels have of their own (the
  auctions' bid, Trappy's trap grid, Secret's phone call, Walk's list of
  games). The profile uses the shared name and selfie screens.
- `art.js`: the app's art for the controller, when the build unpacked it.

## Levels

Every screen state of every level in the catalogue has a screen, and every
message a phone sends has an action in `machine.js`;
`test/games/frantics/look.test.mjs` checks both against the catalogue, so a
level added to the catalogue without a screen fails the tests. Which levels
have been played on a real console is kept in `docs/testing.md`; the other
levels' screens follow what the app does.

The console often announces only the start of something, and the phone goes
through the rest by itself: Secret's call after the ringing, the choice of
whom to sabotage after "you are out", the words of the fox's tip in Walk
(only a key comes). When a level seems stuck, look there first.

## Looks

The controller has two looks, chosen when the page is built, as for the
other games:

- **Our own**, drawn by `css/frantics.css` alone. It is what a build without
  the app, or with `--no-art`, shows.
- **The app's art**, when the page was built with `--frantics-apk` (or the
  app was unpacked by an earlier build). `pipeline/build_frantics.py` cuts
  the pictures out of the app's atlases into `frantics/art/` of the built
  page and writes a `manifest.json` beside them: a picture per slot, a
  font and colours. A slot the app has no picture for keeps our own drawing.
  It also writes `texts/<language>.json` for every language of the app:
  game titles, how to win, the lines of "how to play", the fox's missions and tips,
  the names of the boosts and the app's wording for our own text keys
  (`UI_TEXTS` in the builder maps a key of `texts.js` to the app's). A key
  without a text there keeps our wording.
  What the app's data names is followed, not guessed: the picture on a
  level's button is its settings' `ButtonSprite2D`, a boost's picture comes
  from the app's list of boost icons, and "how to play" (on the intro and
  behind the "?" of the top bar) lists the controls of the level's
  `HowToPlayInstructions`.
  With the app's frame pictures (its top bar, button clay, timer dial and
  the rest: `FRAME` in `screens/play.js`) the controls also sit where the
  app puts them, `data-layout="app"` on the root: the stylesheet's last
  section works in units of the app's 1242 by 2208 sheet with the numbers
  of its prefabs. A build without the whole frame keeps our layout.
  Trappy's field is the app's drawing (`trapMap`) with the cells laid on
  its stones (`TRAP_MAP` in `screens/play.js`, measured from the drawing).
  The fox's call rings and he talks: the app has one sound of nine lines
  per language and the page plays one of them, ending the call with it as
  the app does. Sounds need the PLAY tap that unlocks audio and follow the
  page's mute.

`&look=own` in the page's link shows our own look on a page built with the
art. Only the controller changes; the shared screens (name, selfie) and
what the app has no text for are ours in both looks.

What the app's art settles beyond looks: each arena of Chair is drawn on a
sheet 768 wide and 1024 tall with a mask of where a mine may go, so the map
on the phone is 3:4 and, with the art, refuses a tap outside the arena as
the app does.
