# playlink-bridge

Lets phone browsers play the PS4 PlayLink games *That's You!* and *Knowledge
is Power* on a real console, now that their phone apps are gone from the
stores. A phone opens a web page; a small program on a computer in the same
network forwards every message between the page and the PS4 over the original
companion-app protocol.

## Layout

| Folder | What it is |
|---|---|
| `run.sh` | starts everything: a game, or the demo list of screens |
| `bridge/` | the Go program that talks to the PS4 (UDP) and to the phones (WebRTC): one Go module, `games.go` is its table of games; `_test.go` files sit beside the code they test, the binary is built into `bin/` |
| `bridge/pagelink/` | the link to the phone page: WebRTC server, page host and tunnel (from thats-you-desktop) |
| `web/` | the phone page: plain HTML, CSS and ES modules, no build step |
| `web/js/games/` | what differs per game: `thatsyou/` and `kip/`, each with its messages, state machine and screens; `index.js` is the table of games |
| `pipeline/` | builds the page into `work/web-dist`: `build_page.py` runs it, `build_thatsyou.py` and `build_kip.py` unpack each app's art |
| `scripts/` | `add-player-ips.sh`: extra local addresses for extra phones |
| `docs/` | protocol notes and the message catalogue |
| `work/`, `bin/` | build output, downloaded tools, unpacked apps; not tracked |

## One-time setup

```
python3 -m pipeline.build_page --thatsyou-apk /path/to/thats-you-1.6.apk --kip-apk /path/to/knowledge-is-power-1.5.apk
```

This unpacks the Android apps (`com.playstation.iwyk` 1.6 and
`com.playstation.knowledge` 1.5, checked by SHA-256) with AssetRipper, copies
their art, fonts and texts into the page, and downloads `cloudflared`. Both
apps are optional: without one, that game's screens keep a plain look (for
Knowledge is Power with our own English and Russian wording instead of the
app's 23 languages).

Everything lands in `work/`, which is not tracked: the apps' assets belong to
Sony and must not be committed or published.

## Playing

Start the game on the PS4 and leave it on the screen that waits for players.

```
./run.sh thatsyou <PS4 IP>                                  # one phone
./run.sh kip <PS4 IP>

sudo scripts/add-player-ips.sh en0 192.168.1.231 192.168.1.232
./run.sh thatsyou <PS4 IP> 192.168.1.231 192.168.1.232      # three phones
sudo scripts/add-player-ips.sh remove en0 192.168.1.231 192.168.1.232
```

The bridge prints a link and a QR code. The page is served through a temporary
`trycloudflare.com` tunnel (the camera needs https); game traffic stays on the
local network. The console accepts one player per IP address, so each extra
phone needs an extra address on this computer; only `add-player-ips.sh` needs
`sudo`, the bridge itself runs unprivileged. `VERBOSE=1 ./run.sh ...` logs
every message.

## Looking at the screens without a console

```
./run.sh demo kip        # or: ./run.sh demo thatsyou
```

publishes the page the same way and prints a link (and QR code) to a list of
every screen with sample data. Nothing talks to a PS4. Each screen has a
"demo" pill in a corner that leads back to the list.

## Status

- *That's You!*: played successfully against a real PS4 on 2026-12-21.
- *Knowledge is Power*: its screens are written for this project from a
  traffic capture, the app's scene and its code. Checked against a recorded
  session and in a desktop browser; not yet played against a console through
  this bridge.

## Tests

```
(cd bridge && go test ./...)
node --test $(find web/test -name '*.test.mjs')
```

## Where the parts come from

The phone page and its network library were written by 007hacky007 for
[thats-you-desktop](https://github.com/007hacky007/thats-you-desktop) and are
used here under the MIT licence (`LICENSE.thats-you-desktop`). Copied from
commit `f6bfc505b2a90d2de87bbf23e52a2029feb38ac0`:

| Here | Upstream | Changes |
|---|---|---|
| `web/` | `web/` | live effect previews in the camera's effects panel; `js/games/kip/`, `css/kip.css`, the split into shared code and `js/games/thatsyou/` and the demo list per game are new |
| `bridge/pagelink/` | `native/iwyknet/` (without the Unity plugin parts) | renamed; the bot is `pagebot` |
| `pipeline/` | parts of `pipeline/` | `build_page.py`, `build_kip.py` and `config.py` are new; upstream's `build_web.py` is split into `build_thatsyou.py` and `unity.py` |
| `docs/` | `docs/notes/`, `protocol/` | none |

The bridge itself (`bridge/*.go`) and the scripts are new.
