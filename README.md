# playlink-bridge

[![test](https://github.com/qdeee/playlink-bridge/actions/workflows/test.yml/badge.svg)](https://github.com/qdeee/playlink-bridge/actions/workflows/test.yml)

Play the PS4 PlayLink party games *That's You!* and *Knowledge is Power* with
phone browsers, now that their companion apps are gone from the app stores.

Each player opens a web page on their phone, with no app to install. A small
program on a computer in the same network passes every message between the
page and the PS4, using the protocol the original apps used. The console sees
ordinary players.

> **Unofficial fan project.** It is not affiliated with, endorsed by or
> sponsored by Sony Interactive Entertainment or Wish Studios. It contains no
> game assets. See [Legal](#legal).

## Status

| Game | State |
|---|---|
| *That's You!* | Played against a real PS4. |
| *Knowledge is Power* | All screens done, including the obstacles (ice, gloop, bombs, nibblers), the power-play wheel and the final. Checked against a recorded session and in a desktop browser. Not yet played against a console through this bridge. |
| *Frantics* | In progress. The game uses Unity's UNET instead of the protocol of the other two (see [docs/unet.md](docs/unet.md)). With `./run.sh frantics`, it has been played against a real PS4 from the lobby to the final, also with two phones; some of its mini-games have not come up yet (see [docs/testing.md](docs/testing.md)). The controller comes in our own look or with the app's art. |

The bridge runs on macOS, Linux and Windows. It has been played with on macOS
(Apple silicon) with iPhones. On Linux the tests, the page build, the extra
addresses and the tunnel were checked in a container. On Windows only the
automated tests run (see `.github/workflows/test.yml`), so treat `run.ps1`
and `add-player-ips.ps1` as untested.

## How it works

```
phone browser  --WebRTC, local network-->  bridge (this computer)  --UDP-->  PS4
      ^
      '-- the page itself comes over https through a temporary Cloudflare tunnel
```

- The **bridge** (`bridge/`, Go) joins the game on the PS4 for each phone and
  forwards messages both ways.
- The **page** (`web/`, plain HTML, CSS and JavaScript) draws the game's
  screens: answers, drawing, camera with effects and so on.
- The page has to be served over **https**, because phone browsers only allow
  the camera there. The bridge gets a temporary `trycloudflare.com` address
  for the page, with no account needed, or uses your own tunnel for a fixed
  address (see [A fixed address](#a-fixed-address-optional)). Game traffic
  does not go through the tunnel: the phones talk to the bridge directly over
  the local network.

## Requirements

- A PS4 with the game.
- A computer on the same network as the PS4 and the phones: macOS, Linux or
  Windows, on x64 or Arm.
- Go 1.27 or newer, Python 3.10 or newer.
- Internet access, for the tunnel and for the one-time tool downloads.
- Optional, for the original look: your own copy of the game's Android
  companion app (see [Original look](#original-look)).

## Quick start

```sh
git clone https://github.com/qdeee/playlink-bridge
cd playlink-bridge
python3 -m pipeline.build_page      # builds the page, downloads cloudflared
```

Start the game on the PS4 and wait on the screen where it asks for players.
Then run:

```sh
./run.sh thatsyou       # Windows: .\run.ps1 thatsyou
./run.sh kip            # Windows: .\run.ps1 kip
./run.sh frantics       # Windows: .\run.ps1 frantics
```

The bridge finds the console on your network and asks when there are several.
If it finds none, add the console's IP address: `./run.sh kip 192.168.1.50`.

On Windows use `python` instead of `python3` in the commands above and
below.

The bridge prints a link and a QR code. Open it on a phone and tap **PLAY**.
If the system asks whether `playlink-bridge` may accept incoming connections,
allow it: the phones connect to it on UDP port 47000.

### More than one phone

*Frantics* needs nothing: open the link on every phone.

*That's You!* and *Knowledge is Power* accept only one player per IP address.
There every phone after the first needs an extra address on the computer
running the bridge. Pick
addresses that are free on your network and outside your router's DHCP
range:

```sh
sudo scripts/add-player-ips.sh en0 192.168.1.231 192.168.1.232
./run.sh thatsyou       # three phones: the bridge takes the added addresses by itself
# afterwards:
sudo scripts/add-player-ips.sh remove en0 192.168.1.231 192.168.1.232
```

`en0` is usually the Wi-Fi adapter on a Mac; on Linux `ip link` lists the
adapters (for example `wlan0`). On Windows, in an elevated PowerShell:

```powershell
.\scripts\add-player-ips.ps1 -Adapter Wi-Fi 192.168.1.231 192.168.1.232
.\run.ps1 thatsyou
.\scripts\add-player-ips.ps1 -Remove -Adapter Wi-Fi 192.168.1.231 192.168.1.232
```

Only these scripts need administrator rights; the bridge runs as a normal
user. Two phones have been played with on a real console, in *Frantics*; the
other two games have not been tried with several phones yet.

### Looking at the screens without a console

```sh
./run.sh demo kip        # or: ./run.sh demo thatsyou
```

This prints a link to a list of every screen with sample data. Nothing
connects to a PS4, so it is handy for trying the page on a phone.

### The page's language

Each phone shows the page in its own language. To show it in the console's
language on every phone, name it when you start the bridge:

```sh
PAGE_LANG=ru ./run.sh frantics      # Windows: $env:PAGE_LANG = "ru" first
```

The original apps' translations come with their art (see
[Original look](#original-look)). Without them the page is in English, except
that *Frantics* also has Russian texts of its own.

### A fixed address (optional)

The temporary address changes on every start and takes some seconds to come
up. If you have a domain on Cloudflare, the bridge can use your own
Cloudflare tunnel instead. The address is then the whole link, it never
changes, and it is ready in a couple of seconds: bookmark it or print its QR
code, and reload the page after restarting the bridge, also with another game
or language.
Keep the address to yourself: whoever has it can join your game from your
home network.

1. In the Cloudflare dashboard, open Networking → Tunnels and create a
   tunnel of type *Cloudflared*. From the install command it shows, copy only
   the token (the long string starting with `eyJ`); do not run the command,
   the bridge starts the connector itself.
2. In the tunnel, on the Routes tab, choose Add route → Published
   application: a subdomain and your domain (for example `play.example.org`),
   and Service URL `http://localhost:47080`.
3. Create `tunnel.json` in the bridge's settings folder and make it readable
   only by you; the bridge refuses it otherwise:
   - macOS: `~/Library/Application Support/playlink-bridge/`
   - Linux: `~/.config/playlink-bridge/`
   - Windows: `%AppData%\playlink-bridge\`

   ```json
   {
     "hostname": "play.example.org",
     "secret_path": "output of: openssl rand -hex 16",
     "local_port": 47080,
     "token": "the tunnel token"
   }
   ```

   ```sh
   chmod 600 ~/Library/Application\ Support/playlink-bridge/tunnel.json   # macOS; on Linux the path above
   ```
4. Start the bridge as usual. It logs `connecting your own tunnel for ...`
   and prints `https://play.example.org/<secret_path>/...` as the link.

A fixed host name is easy to guess, so the page is served only below the
secret path; every other path answers 404. The page tells Cloudflare not to
keep copies of it. `-tunnel-config <file>` reads the settings from another
file. To go back to temporary addresses, rename or delete `tunnel.json`.

### Keeping the keys of a link (optional)

Without your own tunnel the link carries the keys that let a phone join, and
they are new on every start. To keep them, make up a secret once and pass it
each time. An open page then also finds the bridge again after a restart
without a reload:

```sh
openssl rand -hex 16                                  # prints a new secret
JOIN_KEY=<the secret> ./run.sh frantics   # Windows: $env:JOIN_KEY = "<the secret>" first
```

### When something does not work

- `VERBOSE=1 ./run.sh ...` logs every message between the page and the
  console.
- `RECORD=1 ./run.sh ...` (Windows: `$env:RECORD = "1"` first) records the whole
  session into `work/sessions/` and shows a "bug" button on the phones that
  marks a moment in it. The file holds the players' names and selfies. See
  [docs/testing.md](docs/testing.md).
- The bridge does not find the console: it must be on, not in rest mode, and
  on the same network as this computer. Some routers keep Wi-Fi and cable
  apart; then pass the console's IP address.
- "No game found" on the phone means the console did not answer. Check the IP
  address and that the game is waiting for players.
- Adding `&debug=1` to the page's link (`#debug=1` to your own fixed address)
  shows a log panel on the phone.

## Original look

Without the apps the page uses a plain, high-contrast look with built-in
texts (for Frantics, a look of our own). To get the original art, fonts,
sounds and translations, pass your own copies of the Android apps to the
build:

```sh
python3 -m pipeline.build_page \
  --thatsyou-apk /path/to/com.playstation.iwyk-1.6.apk \
  --kip-apk /path/to/com.playstation.knowledge-1.5.apk \
  --frantics-apk /path/to/com.playstation.frantics-1.8.apk
```

- Each app is unpacked once and kept in `work/`, so later builds can leave
  its option out. `--no-art` builds the plain page again without removing
  anything.
- For Frantics the build takes the pictures (each level's button, the
  auction's lots, the controls of "how to play"), the font, the sounds of
  the fox's phone call with his voice and, in every language of the app,
  its wording: game titles, how to win and to play, the fox's missions,
  buttons and headings. What the app has no text for stays ours. A page
  built with the art still shows our own look when `&look=own` is added to
  its link.

- Only these versions are accepted; the build checks each file's SHA-256.
- The build unpacks the apps with [AssetRipper](https://github.com/AssetRipper/AssetRipper).
  It is downloaded on first use from its GitHub release, and its checksum is
  verified.
- Everything taken from the apps stays in `work/`, which git ignores. This
  repository does not contain or link to the apps or anything taken from them.
- While the bridge runs, the built page, including that art, can be reached
  by anyone who has the tunnel's random address, or, with your own tunnel,
  the link with its secret path. Nothing is served when the bridge stops.

## Repository layout

| Path | What it is |
|---|---|
| `run.sh`, `run.ps1` | start the bridge for a game, or the demo (macOS and Linux; Windows) |
| `bridge/` | the bridge (one Go module). `games.go` lists the games; `pagelink/` is the WebRTC link to the page and the tunnel; `unet/` is the UNET transport for *Frantics*, `cmd/probe-frantics` joins it without a phone |
| `web/` | the phone page. Shared code is in the top folders of `web/js/`; each game has `web/js/games/<game>/`, listed in `web/js/games/index.js` |
| `pipeline/` | builds the page into `work/web-dist`; `build_thatsyou.py`, `build_kip.py` and `build_frantics.py` take the art from each app |
| `scripts/` | `session.mjs` prints a recorded session; extra local addresses for extra phones (`.sh` for macOS and Linux, `.ps1` for Windows) |
| `docs/` | notes on the protocol and the original phone app, and a catalogue of messages |
| `work/`, `bin/` | build output, downloaded tools, unpacked apps (not tracked) |

`web/README.md` describes the page in more detail.

Adding a game means adding a folder in `web/js/games/` and one entry each in
`web/js/games/index.js`, `pipeline/build_page.py` and `bridge/games.go`.

## Tests

```sh
(cd bridge && go test ./...)
node --test $(find web/test -name '*.test.mjs')
```

Node.js 20 or newer is only needed for the page's tests. GitHub Actions runs
these tests and a plain-look page build on Linux, macOS and Windows.

## Credits

The phone page, the WebRTC link (`bridge/pagelink/`, called `iwyknet`
upstream), parts of the build and the protocol notes in `docs/` come from
[thats-you-desktop](https://github.com/007hacky007/thats-you-desktop) by
007hacky007. They are used under the MIT License; the notice is in
[`LICENSE.thats-you-desktop`](LICENSE.thats-you-desktop). They were copied
from upstream commit `f6bfc505b2a90d2de87bbf23e52a2029feb38ac0` and changed
as follows:

| Here | Upstream | Changes |
|---|---|---|
| `web/` | `web/` | each game in its own folder, *Knowledge is Power* screens, live previews in the camera's effects panel, a demo list per game |
| `bridge/pagelink/` | `native/iwyknet/` (without the Unity plugin) | renamed, part of the bridge's Go module |
| `pipeline/` | parts of `pipeline/` | a builder per game; `build_kip.py` is new |
| `docs/` | `docs/notes/`, `protocol/` | none |

The bridge itself (`bridge/*.go`), the *Knowledge is Power* code and the
scripts were written for this project.

## Legal

- This is an independent, non-commercial fan project. It is not affiliated
  with, endorsed by or sponsored by Sony Interactive Entertainment, Wish
  Studios or any other rights holder.
- PlayStation, PS4 and PlayLink are trademarks of Sony Interactive
  Entertainment Inc. *That's You!* and *Knowledge is Power* are trademarks of
  their respective owners. They are named here only to say which games this
  software works with.
- This repository contains no code, art, audio, fonts or text from the
  games or their apps. The original look is optional: the build takes it
  only from copies of the apps that you supply, and only on your own
  computer.
- The notes in `docs/` describe how the phone apps talk to the console. They
  were written to make the games playable again with software of your own,
  that is, for interoperability.
- You need your own copy of the game to play. Please do not use this project
  to share anything taken from the games or their apps.
- The software is provided as is, without warranty of any kind. You use it at
  your own risk.

## License

[MIT](LICENSE) for this project's own code. The parts taken from
thats-you-desktop stay under their MIT License
([`LICENSE.thats-you-desktop`](LICENSE.thats-you-desktop)).
