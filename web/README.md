# Phone page

Static page that replaces the discontinued phone app. Vanilla ES modules, no
build step, no dependencies. Works in iOS Safari 16.4+ and Android Chrome 120+.

## Serving locally

- Neutral mode (no art, built-in English): `python3 -m pipeline.web_serve`
  (or `python3 -m http.server -d web`), then open `http://127.0.0.1:8088/`.
- Art mode (the app's art, fonts and texts from your own APK):
  `python3 -m pipeline.build_page` then `python3 -m pipeline.web_serve --art`.
  The art is copied into `work/web-dist` at build time and is never committed.

`http://127.0.0.1` and `http://localhost` are secure contexts, so the camera and
the service worker work there. On a phone the page must be served over https.

## Fragment keys

- `#h=..&p=..&u=..&w=..&f=..&t=..` join parameters from the game's QR code
  (parsed by `js/net/params.js`; never sent anywhere).
- No join parameters at all: the page asks the bridge that serves it
  (`join.json`, only with the owner's own tunnel) for them and the keys below.
- `#debug=1` shows the log overlay (can be combined with the join keys).
- `#lang=ru` shows the page in that language instead of the phone's (the bridge
  adds it with `PAGE_LANG`).
- `#rec=1` is added by a bridge that records (`RECORD=1`): the page sends it its
  log and shows the bug button (`js/ui/recorder.js`). With `#demo=` it only
  shows the button.
- `#demo` lists every demo screen; `#demo=<screen>[:<variant>]` renders one
  screen from its module's `demos` export without a connection.
  `&overlay=<id>[:<arg>]` adds an overlay: `popup:<reason>[:reconnect]`
  (reasons gamefull, version, onlyone, notallowed, failed, nogame, replaced,
  shutdown), `pause`, `leave`, `reconnecting`, `bad-connection`.
  Example: `#demo=holding:look-at-tv&overlay=pause`.
- `&look=own` (Frantics only) shows our own look even when the build holds
  the app's art.

## Structure

Code both games use sits in the top folders of `js/`; what differs per game
sits in `js/games/<game>/`:

| Folder | Holds |
|---|---|
| `js/net/` | the link to the bridge, shared messages, images and resources |
| `js/game/` | the session: joining, rejoining, profile, popups (`game.js`) |
| `js/camera/` | camera with effects and photo capture |
| `js/ui/` | screen host, registry, overlays, shared screens (connect, name, selfie, holding, continue) and components |
| `js/assets/`, `js/i18n/`, `js/util/` | art lookup, texts, small helpers |
| `js/games/index.js` | the table of games; the only place in shared code that names them |
| `js/games/thatsyou/` | That's You!: `page.js`, `def.js`, `messages.js`, `machine.js`, `uploads.js`, `texts.js`, `art.js`, `screens/`, `components/`, `draw/` |
| `js/games/kip/` | Knowledge is Power: `page.js`, `def.js`, `messages.js`, `machine.js`, `texts.js`, `art.js`, `screens/`, plus its obstacles and full-screen helper |
| `js/games/frantics/` | Frantics: `page.js`, `def.js`, its UNET message code, `machine.js`, `texts.js`, `art.js`, `screens/play.js` |

A game describes itself to the shared page in `page.js` (texts, screens, how
to load its art, an optional start hook) and to the session in `def.js`
(interface version, message check, state machine). `main.js` and
`js/ui/registry.js` reach a game only through the table, by the `g=` of the
join link. The rule for the shared folders: they name no game and none of
one game's rounds; whatever only one game needs lives in its folder.
`test/` mirrors the same folders (`test/games/<game>/`).

To add a game: a folder with `page.js` and `def.js`, one line in
`js/games/index.js`, a stylesheet in `index.html`, a builder in
`pipeline/build_page.py` and a profile in `bridge/games.go`.


- `index.html` (CSP, see the contract), `manifest.webmanifest`, `sw.js`,
  `icons/icon.svg`.
- `js/main.js` boot: i18n, assets, theme, service worker registration, then
  `game/game.js` and `camera/media.js` by dynamic import (a failure shows a
  plain error screen with `data-testid="boot-error"`).
- `js/ui/app.js` screen host: mounts the screen of `game.view`, keeps
  `document.body.dataset.screen / .variant / .overlay`, the nav bar (leave
  button on every screen except connect), the scenario background and the
  overlays. Overlay priority, highest first: popup, leave, reconnecting,
  pause, effects, bad-connection.
- `js/ui/registry.js` maps every screen id to a dynamic import, so one broken
  module only breaks its own screen (`data-testid="screen-error"`).
- Screens get `ctx = { el, game, media, i18n, assets, h, icon, log, sound, overlay }`.
  `ctx.overlay.open(id) / close(id) / isOpen(id)` is a small addition to the
  contract: camera screens use it for the `effects` overlay so the body
  dataset reflects it.
- Shared helpers: `ui/flick.js` (`attachFlick`), `ui/hold.js` (`attachHold`),
  `ui/icons.js` (our own SVG icons; in art mode the atlas sprite),
  `ui/sound.js` (optional, no-op without art, unlocked by the PLAY tap),
  `util/dom.js` (`h`, `clear`, `setText`, `clampCodePoints`, `byTestId`).
- CSS classes other screens may reuse (base.css): `stack`, `row`, `panel`,
  `card-panel`, `btn`, `btn-primary`, `btn-danger`, `btn-small`, `btn-icon`,
  `btn-big`, `title`, `text`, `small`, `game-text`, `pill`, `polaroid`,
  `photo`, `spinner`, `dots`, `badge-icon`, `text-field`, `toggle`.

## Safety rules

No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`
or `new Function` anywhere: `web/test/lint` fails on them. Game strings go
through `textContent` only and are shown with `white-space: pre-line`.

## Art versus neutral

The art and texts of a game sit in a folder of the built page named after it
(`thatsyou/`, `kip/`). Each game loads its own through `loadArt` of its `page.js`: That's You! with
the manifest reader `js/assets/assets.js` plus its own sections (cards,
scenarios), Knowledge is Power with `js/games/kip/art.js`, Frantics with
`js/games/frantics/art.js` (a look of its own without the app, see that
folder's README). Missing or invalid -> neutral mode: system fonts,
high contrast dark theme, numbered card tiles, our own icons and English
texts. With the manifest `body.art` is set and CSS variables carry the fonts
(`--font-heading`, `--font-body`, `--font-text`) and images (`--art-table`,
`--art-polaroid`, ...). Sprite borders in the manifest are
`[left, right, top, bottom]` as in the atlas prefab.

`js/i18n/i18n.js` reads the game's `i18n/index.json` and the picked language
file; any missing key falls back to our own English wording (`js/i18n/en.js`
for the shared screens, the game's `texts.js` for its own), then to
the key itself. Language pick: exact match, `es-*` (not `es-ES`) to `es-MX`,
`nb`/`nn` to `no`, language prefix, else English. Arabic switches to
right-to-left.

## Offline

`sw.js` precaches the files listed in `precache.json` (written by the build)
into `playlink-<version>` and serves them cache-first; opening the page checks
`precache.json` in the background and swaps to a newer build for the next
load. Without `precache.json` (plain `web/`), it is network first with a
runtime cache fallback so development never serves stale files (a deliberate
deviation from the contract's cache-first rule, only in that mode).

## Test ids

connect `connect-play`; nav `leave`; leave overlay `leave-confirm`,
`leave-cancel`; popup `popup` (with `data-reason`), `popup-reconnect`,
`popup-close`; name `name-input`, `name-guest`, `name-next`; card `card-1` ..
`card-12`, `card-confirm`; confirm `profile-confirm`, `profile-edit-name`,
`profile-edit-card`, `profile-edit-photo`; continue `continue`, `start`
(press and hold 2 s). The play screens' ids are listed in the contract.

## Tests

`node --test web/test/` (U5 parts: `test/ui`, `test/i18n`, `test/assets`,
`test/lint`). `test/ui/fakedom.mjs` is a tiny DOM stand-in for screen tests.
