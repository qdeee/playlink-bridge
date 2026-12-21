"""Find PS4 consoles on the local network.

The companion apps use the console's standard device discovery: a UDP
broadcast to port 987, answered with HTTP-like headers that include the
console name and the title that is currently running.
"""

import socket
import time

DISCOVERY_PORT = 987
REQUEST = b"SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00020020"


def discover(timeout=3.0, broadcast="255.255.255.255"):
    """Return {ip: {header: value}} for every console that answered."""
    found = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.settimeout(0.5)
        deadline = time.monotonic() + timeout
        next_send = 0.0
        while time.monotonic() < deadline:
            if time.monotonic() >= next_send:
                sock.sendto(REQUEST, (broadcast, DISCOVERY_PORT))
                next_send = time.monotonic() + 1.0
            try:
                data, addr = sock.recvfrom(2048)
            except socket.timeout:
                continue
            found[addr[0]] = parse_response(data)
    return found


def parse_response(data):
    lines = data.decode("utf-8", "replace").splitlines()
    info = {"status": lines[0] if lines else ""}
    for line in lines[1:]:
        key, sep, value = line.partition(":")
        if sep:
            info[key.strip()] = value.strip()
    return info
