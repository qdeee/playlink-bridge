"""Wire format of the PlayLink companion protocol (Knowledge is Power).

Reverse-engineered from a packet capture. Everything is little-endian UDP.
The phone sends to the console on port 9066; the console sends to the phone's
IP on port 9060 (not to the source port of the phone's packets).

Packet kinds, told apart by a 2-byte magic:

  0c89  hello        magic, 5 constant bytes, 1 nonce byte, u32 len, device UID
  4edd  hello reply  magic, 5 constant bytes, the same nonce byte
  8a33  ack          magic, i32 last received sequence number (-1 = none),
                     32 zero bytes. Sent on every data packet and once a second.
  ae7f  data         magic, u32 seq, u32 fragment count, u32 fragment index,
                     u32 fragment size, u32 fragment offset, fragment bytes.
                     A message larger than 1002 bytes is split into fragments
                     that share one sequence number.

A reassembled data payload is one message envelope:

  3329, i32 id, u32 len, body

  id == -7503  body is one UTF-8 JSON object with a "TypeString" field
  otherwise    id is a transfer id and body is either raw bytes (a JPEG,
               announced beforehand by a JSON message carrying the same
               TransferID) or a batch of JSON messages:
               841240ee, then repeated (u32 len, i32 -7503, JSON), then 3290
"""

import json
import struct
from dataclasses import dataclass

CLIENT_LISTEN_PORT = 9060
SERVER_PORT = 9066

MAGIC_HELLO = b"\x0c\x89"
MAGIC_HELLO_REPLY = b"\x4e\xdd"
MAGIC_ACK = b"\x8a\x33"
MAGIC_DATA = b"\xae\x7f"
MAGIC_ENVELOPE = b"\x33\x29"

HELLO_CONST = bytes.fromhex("e8846103f4")
HELLO_REPLY_CONST = bytes.fromhex("96663b274f")

JSON_ID = -7503
BATCH_BEGIN = bytes.fromhex("841240ee")
BATCH_END = bytes.fromhex("3290")

MAX_FRAGMENT = 1002
_DATA_HEADER = struct.Struct("<2s5I")
_ENVELOPE_HEADER = struct.Struct("<2siI")


class WireError(ValueError):
    pass


# --- packets ---------------------------------------------------------------


def encode_hello(uid: str, nonce: int) -> bytes:
    raw = uid.encode("ascii")
    return MAGIC_HELLO + HELLO_CONST + bytes([nonce & 0xFF]) + struct.pack("<I", len(raw)) + raw


def encode_ack(seq: int) -> bytes:
    return MAGIC_ACK + struct.pack("<i", seq) + bytes(32)


def encode_data(seq: int, payload: bytes) -> list[bytes]:
    """Split one message envelope into data packets sharing `seq`."""
    chunks = [payload[i : i + MAX_FRAGMENT] for i in range(0, len(payload), MAX_FRAGMENT)] or [b""]
    packets = []
    for index, chunk in enumerate(chunks):
        header = _DATA_HEADER.pack(MAGIC_DATA, seq, len(chunks), index, len(chunk), index * MAX_FRAGMENT)
        packets.append(header + chunk)
    return packets


@dataclass(frozen=True)
class Hello:
    nonce: int
    uid: str


@dataclass(frozen=True)
class HelloReply:
    nonce: int


@dataclass(frozen=True)
class Ack:
    seq: int


@dataclass(frozen=True)
class Fragment:
    seq: int
    count: int
    index: int
    offset: int
    data: bytes


def decode_packet(packet: bytes):
    magic = packet[:2]
    try:
        if magic == MAGIC_ACK:
            return Ack(struct.unpack_from("<i", packet, 2)[0])
        if magic == MAGIC_DATA:
            _, seq, count, index, size, offset = _DATA_HEADER.unpack_from(packet)
            data = packet[_DATA_HEADER.size : _DATA_HEADER.size + size]
            if len(data) != size or index >= count:
                raise WireError("truncated data packet")
            return Fragment(seq, count, index, offset, data)
        if magic == MAGIC_HELLO_REPLY:
            return HelloReply(packet[7])
        if magic == MAGIC_HELLO:
            (length,) = struct.unpack_from("<I", packet, 8)
            return Hello(packet[7], packet[12 : 12 + length].decode("ascii"))
    except (struct.error, IndexError) as exc:
        raise WireError(f"malformed packet {packet[:16].hex()}") from exc
    raise WireError(f"unknown packet magic {magic.hex()} ({len(packet)} bytes: {packet[:32].hex()})")


# --- message envelopes -------------------------------------------------------


@dataclass(frozen=True)
class JsonMessage:
    type: str
    fields: dict

    def __str__(self):
        return f"{self.type} {json.dumps(self.fields, ensure_ascii=False)}"


@dataclass(frozen=True)
class BinaryMessage:
    transfer_id: int
    data: bytes

    def __str__(self):
        return f"<binary transfer {self.transfer_id}, {len(self.data)} bytes>"


def _json_bytes(type_string: str, fields: dict) -> bytes:
    obj = {"TypeString": type_string, **fields}
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def encode_json(type_string: str, fields: dict | None = None) -> bytes:
    body = _json_bytes(type_string, fields or {})
    return _ENVELOPE_HEADER.pack(MAGIC_ENVELOPE, JSON_ID, len(body)) + body


def encode_binary(transfer_id: int, data: bytes) -> bytes:
    return _ENVELOPE_HEADER.pack(MAGIC_ENVELOPE, transfer_id, len(data)) + data


def _parse_json(raw: bytes) -> JsonMessage:
    try:
        obj = json.loads(raw.decode("utf-8"))
        type_string = obj.pop("TypeString")
    except (ValueError, KeyError, AttributeError) as exc:
        raise WireError(f"bad JSON message {raw[:60]!r}") from exc
    return JsonMessage(type_string, obj)


def decode_envelope(payload: bytes) -> list:
    """Return the messages carried by one reassembled data payload."""
    try:
        magic, ident, length = _ENVELOPE_HEADER.unpack_from(payload)
    except struct.error as exc:
        raise WireError("truncated envelope") from exc
    if magic != MAGIC_ENVELOPE:
        raise WireError(f"unknown envelope magic {magic.hex()}")
    body = payload[_ENVELOPE_HEADER.size : _ENVELOPE_HEADER.size + length]
    if len(body) != length:
        raise WireError("truncated envelope body")
    if ident == JSON_ID:
        return [_parse_json(body)]
    if body.startswith(BATCH_BEGIN):
        messages = []
        pos = len(BATCH_BEGIN)
        while pos + 8 <= len(body):
            size, _ = struct.unpack_from("<Ii", body, pos)
            pos += 8
            messages.append(_parse_json(body[pos : pos + size]))
            pos += size
        return messages
    return [BinaryMessage(ident, body)]
