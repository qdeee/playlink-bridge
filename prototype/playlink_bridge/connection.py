"""Reliable message connection to a PlayLink game running on a PS4."""

import asyncio
import logging
import random
import socket
import time

from . import wire

log = logging.getLogger("playlink.conn")

HELLO_INTERVAL = 1.5
ACK_INTERVAL = 1.0
RESEND_INTERVAL = 0.7
TICK = 0.1


class _Receiver(asyncio.DatagramProtocol):
    def __init__(self, connection):
        self.connection = connection

    def datagram_received(self, data, addr):
        self.connection._on_datagram(data, addr)

    def error_received(self, exc):
        log.warning("socket error: %s", exc)


class Connection:
    """One player's link to the console.

    `on_message` is called with each wire.JsonMessage / wire.BinaryMessage the
    console sends, in order. `on_connected` is called once the console has
    answered the hello.
    """

    def __init__(self, host, uid, *, on_message, on_connected=None,
                 listen_port=wire.CLIENT_LISTEN_PORT, server_port=wire.SERVER_PORT):
        self.host = host
        self.uid = uid
        self.on_message = on_message
        self.on_connected = on_connected
        self.listen_port = listen_port
        self.server = (host, server_port)

        self.connected = False
        self.last_heard = None
        self._nonce = random.randrange(256)
        self._send_sock = None
        self._transport = None
        self._task = None

        self._next_seq = 1
        self._unacked = {}       # seq -> [packets, last send time]
        self._recv_seq = -1      # last delivered sequence number
        self._fragments = {}     # seq -> {index: bytes}
        self._last_hello = 0.0
        self._last_ack = 0.0

    async def start(self):
        loop = asyncio.get_running_loop()
        self._transport, _ = await loop.create_datagram_endpoint(
            lambda: _Receiver(self), local_addr=("0.0.0.0", self.listen_port))
        self._send_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._send_sock.setblocking(False)
        self._send_sock.bind(("0.0.0.0", 0))
        loop.add_reader(self._send_sock, self._on_send_sock_readable)
        self._task = asyncio.create_task(self._run())

    async def close(self):
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        if self._send_sock:
            asyncio.get_running_loop().remove_reader(self._send_sock)
            self._send_sock.close()
        if self._transport:
            self._transport.close()

    # --- sending -----------------------------------------------------------

    def send_json(self, type_string, fields=None):
        log.info("-> %s %s", type_string, fields or {})
        self._send_payload(wire.encode_json(type_string, fields))

    def send_binary(self, transfer_id, data):
        log.info("-> <binary transfer %d, %d bytes>", transfer_id, len(data))
        self._send_payload(wire.encode_binary(transfer_id, data))

    def _send_payload(self, payload):
        seq = self._next_seq
        self._next_seq += 1
        packets = wire.encode_data(seq, payload)
        self._unacked[seq] = [packets, 0.0]
        if self.connected:
            self._transmit(seq)

    def _transmit(self, seq):
        entry = self._unacked[seq]
        for packet in entry[0]:
            self._sendto(packet)
        entry[1] = time.monotonic()

    def _sendto(self, packet):
        try:
            self._send_sock.sendto(packet, self.server)
        except OSError as exc:
            log.warning("send failed: %s", exc)

    def _send_ack(self):
        self._sendto(wire.encode_ack(self._recv_seq))
        self._last_ack = time.monotonic()

    async def _run(self):
        while True:
            now = time.monotonic()
            if not self.connected and now - self._last_hello >= HELLO_INTERVAL:
                self._sendto(wire.encode_hello(self.uid, self._nonce))
                self._last_hello = now
            if now - self._last_ack >= ACK_INTERVAL:
                self._send_ack()
            if self.connected:
                for seq in sorted(self._unacked):
                    if now - self._unacked[seq][1] >= RESEND_INTERVAL:
                        self._transmit(seq)
            await asyncio.sleep(TICK)

    # --- receiving ---------------------------------------------------------

    def _on_send_sock_readable(self):
        try:
            data, addr = self._send_sock.recvfrom(2048)
        except OSError:
            return
        self._on_datagram(data, addr)

    def _on_datagram(self, data, addr):
        if addr[0] != self.host:
            return
        try:
            packet = wire.decode_packet(data)
        except wire.WireError as exc:
            log.warning("ignoring packet: %s", exc)
            return
        self.last_heard = time.monotonic()

        if isinstance(packet, wire.HelloReply):
            if packet.nonce != self._nonce:
                log.warning("hello reply with unexpected nonce %#x (sent %#x)", packet.nonce, self._nonce)
            if not self.connected:
                self.connected = True
                log.info("console answered the hello")
                for seq in sorted(self._unacked):
                    self._transmit(seq)
                if self.on_connected:
                    self.on_connected()
        elif isinstance(packet, wire.Ack):
            for seq in [s for s in self._unacked if s <= packet.seq]:
                del self._unacked[seq]
        elif isinstance(packet, wire.Fragment):
            self._on_fragment(packet)

    def _on_fragment(self, frag):
        # The console keeps counting across reconnects, so the first sequence
        # number we see is taken as the starting point.
        if self._recv_seq == -1 and not self._fragments:
            self._recv_seq = frag.seq - 1
        if frag.seq > self._recv_seq:
            self._fragments.setdefault(frag.seq, {})[frag.index] = (frag.count, frag.data)
            self._deliver_ready()
        self._send_ack()

    def _deliver_ready(self):
        while True:
            seq = self._recv_seq + 1
            parts = self._fragments.get(seq)
            if not parts:
                return
            count = next(iter(parts.values()))[0]
            if len(parts) < count:
                return
            payload = b"".join(parts[i][1] for i in range(count))
            del self._fragments[seq]
            self._recv_seq = seq
            try:
                messages = wire.decode_envelope(payload)
            except wire.WireError as exc:
                log.warning("undecodable message seq %d: %s", seq, exc)
                continue
            for message in messages:
                log.info("<- %s", message)
                try:
                    self.on_message(message)
                except Exception:
                    log.exception("message handler failed")
