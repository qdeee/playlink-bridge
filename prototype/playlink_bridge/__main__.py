import argparse
import asyncio
import logging
import sys
import uuid
from pathlib import Path

from .discovery import discover
from .player import Player

STATE_DIR = Path(".state")


def load_uid(name):
    """A stable device id per player name, so restarts reuse the same slot."""
    safe = "".join(c if c.isalnum() else "_" for c in name)
    path = STATE_DIR / f"uid-{safe}.txt"
    if path.exists():
        return path.read_text().strip()
    uid = str(uuid.uuid4()).upper()
    STATE_DIR.mkdir(exist_ok=True)
    path.write_text(uid + "\n")
    return uid


def cmd_discover(args):
    consoles = discover(timeout=args.timeout)
    if not consoles:
        print("No consoles answered.")
        return 1
    for ip, info in consoles.items():
        app = info.get("running-app-name", "nothing running")
        print(f"{ip}\t{info.get('host-name', '?')}\t{app}")
    return 0


async def run_join(args):
    photo = Path(args.photo).read_bytes() if args.photo else None
    player = Player(args.host, args.uid or load_uid(args.name), args.name,
                    avatar=args.avatar, photo=photo)
    try:
        await player.start()
    except OSError as exc:
        print(f"Cannot listen on UDP port 9060: {exc}", file=sys.stderr)
        return 1
    print(f"Joining {args.host} as {args.name!r} (Ctrl-C to stop)")
    waited = 0.0
    try:
        while True:
            await asyncio.sleep(1)
            waited += 1
            if waited == 10 and player.connection.last_heard is None:
                print("Nothing received from the console yet. Check that the game is waiting for "
                      "players and that the firewall allows incoming UDP on port 9060.", file=sys.stderr)
    finally:
        await player.close()


def main():
    parser = argparse.ArgumentParser(prog="playlink_bridge")
    parser.add_argument("-v", "--verbose", action="store_true", help="log packets-level warnings and debug output")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("discover", help="list PS4 consoles on the local network")
    p.add_argument("--timeout", type=float, default=3.0)

    p = sub.add_parser("join", help="join a running game as a scripted player")
    p.add_argument("host", help="IP address of the PS4")
    p.add_argument("--name", default="Bridge", help="player name shown in the game")
    p.add_argument("--avatar", help="avatar id, e.g. SPACEMAN (default: first free one)")
    p.add_argument("--photo", help="JPEG to send as the player's selfie")
    p.add_argument("--uid", help="device id to present (default: generated once per name)")

    args = parser.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    if args.command == "discover":
        return cmd_discover(args)
    try:
        return asyncio.run(run_join(args))
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
