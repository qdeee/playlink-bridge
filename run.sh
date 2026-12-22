#!/bin/bash
# Starts the bridge for one of the games.
#   ./run.sh thatsyou <PS4 IP> [extra player IP ...]
#   ./run.sh kip      <PS4 IP> [extra player IP ...]
#   ./run.sh frantics <PS4 IP> [extra player IP ...]
#   ./run.sh demo     thatsyou|kip|frantics   every screen with sample data, no PS4 needed
# RECORD=1 ./run.sh ...   records the session into work/sessions (see docs/testing.md)
# PAGE_LANG=ru ./run.sh ...  shows the page in this language on every phone (default: each phone's own)
# JOIN_KEY=<secret> ./run.sh ...  keeps the phones' keys the same after a restart (see README)
# Extra player IPs must already exist on this computer (see scripts/add-player-ips.sh).
# Build the phone page first: python3 -m pipeline.build_page --thatsyou-apk <app.apk> --kip-apk <app.apk>
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
usage() { echo "usage: $0 thatsyou|kip|frantics <PS4 IP> [extra player IP ...]   or   $0 demo thatsyou|kip|frantics" >&2; exit 1; }
[ $# -ge 2 ] || usage
game="$1"; console="$2"; shift 2
demo=""
if [ "$game" = demo ]; then demo=1; game="$console"; console=""; fi
case "$game" in thatsyou|kip|frantics) ;; *) usage ;; esac
ips="$(IFS=,; echo "$*")"
page="$here/work/web-dist"
[ -f "$page/index.html" ] || { echo "the phone page is not built yet: run  python3 -m pipeline.build_page  in $here" >&2; exit 1; }
cloudflared="$(ls "$here"/work/tools/cloudflared-*/cloudflared 2>/dev/null | tail -1)"
[ -n "$cloudflared" ] || cloudflared="$(command -v cloudflared || true)"
[ -n "$cloudflared" ] || { echo "cloudflared not found: run  python3 -m pipeline.build_page  in $here" >&2; exit 1; }
(cd "$here/bridge" && go build -o "$here/bin/playlink-bridge" .)
if [ -n "$demo" ]; then exec "$here/bin/playlink-bridge" -demo -game "$game" -page "$page" -cloudflared "$cloudflared" ${PAGE_LANG:+-lang "$PAGE_LANG"}; fi
exec "$here/bin/playlink-bridge" -game "$game" -console "$console" -page "$page" \
  -cloudflared "$cloudflared" -player-ips "$ips" ${VERBOSE:+-verbose} \
  ${PAGE_LANG:+-lang "$PAGE_LANG"} ${RECORD:+-record "$here/work/sessions"}
