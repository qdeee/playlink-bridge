import unittest

from playlink_bridge import wire

# Packets taken verbatim from a capture of the official app talking to the game.
CAPTURED_INTERFACE_VERSION = bytes.fromhex(
    "ae7f0300000001000000000000005b000000000000003329b1e2ffff51000000"
) + b'{"TypeString":"InterfaceVersionMessage","InterfaceVersion":"KIP_2016-11-14-1222"}'
CAPTURED_ACK = bytes.fromhex("8a3307000000" + "00" * 32)
CAPTURED_ACK_NONE = bytes.fromhex("8a33ffffffff" + "00" * 32)
CAPTURED_HELLO_REPLY = bytes.fromhex("4edd96663b274f1b")
CAPTURED_HELLO_PREFIX = bytes.fromhex("0c89e8846103f41b24000000")
CAPTURED_SPLIT_TAIL = bytes.fromhex("ae7f06000000020000000100000001000000ea03000090")


class PacketTests(unittest.TestCase):
    def test_hello(self):
        uid = "00000000-AAAA-BBBB-CCCC-000000000000"
        packet = wire.encode_hello(uid, 0x1B)
        self.assertEqual(packet, CAPTURED_HELLO_PREFIX + uid.encode())
        self.assertEqual(wire.decode_packet(packet), wire.Hello(0x1B, uid))

    def test_hello_reply(self):
        self.assertEqual(wire.decode_packet(CAPTURED_HELLO_REPLY), wire.HelloReply(0x1B))

    def test_ack(self):
        self.assertEqual(wire.encode_ack(7), CAPTURED_ACK)
        self.assertEqual(wire.encode_ack(-1), CAPTURED_ACK_NONE)
        self.assertEqual(wire.decode_packet(CAPTURED_ACK), wire.Ack(7))

    def test_single_json_packet(self):
        payload = wire.encode_json("InterfaceVersionMessage", {"InterfaceVersion": "KIP_2016-11-14-1222"})
        self.assertEqual(wire.encode_data(3, payload), [CAPTURED_INTERFACE_VERSION])
        frag = wire.decode_packet(CAPTURED_INTERFACE_VERSION)
        self.assertEqual((frag.seq, frag.count, frag.index, frag.offset), (3, 1, 0, 0))
        self.assertEqual(wire.decode_envelope(frag.data),
                         [wire.JsonMessage("InterfaceVersionMessage", {"InterfaceVersion": "KIP_2016-11-14-1222"})])

    def test_fragmentation(self):
        payload = bytes(range(256)) * 4 + b"\x90" * 979   # 1003 bytes -> 1002 + 1
        packets = wire.encode_data(6, payload[:1002] + b"\x90")
        self.assertEqual(len(packets), 2)
        self.assertEqual(packets[1], CAPTURED_SPLIT_TAIL)
        frags = [wire.decode_packet(p) for p in packets]
        self.assertEqual(b"".join(f.data for f in frags), payload[:1002] + b"\x90")
        self.assertEqual([f.offset for f in frags], [0, 1002])

    def test_unknown_magic(self):
        with self.assertRaises(wire.WireError):
            wire.decode_packet(b"\x00\x00\x00\x00")


class EnvelopeTests(unittest.TestCase):
    def test_non_ascii_json(self):
        payload = wire.encode_json("ClientPlayerProfileMessage", {"playerName": "Игрок"})
        self.assertIn("Игрок".encode("utf-8"), payload)
        self.assertEqual(wire.decode_envelope(payload)[0].fields, {"playerName": "Игрок"})

    def test_binary(self):
        payload = wire.encode_binary(2, b"\xff\xd8jpeg")
        self.assertEqual(wire.decode_envelope(payload), [wire.BinaryMessage(2, b"\xff\xd8jpeg")])

    def test_batch(self):
        first = b'{"TypeString":"A","x":1}'
        second = b'{"TypeString":"B"}'
        body = wire.BATCH_BEGIN
        for raw in (first, second):
            body += len(raw).to_bytes(4, "little") + (wire.JSON_ID).to_bytes(4, "little", signed=True) + raw
        body += wire.BATCH_END
        payload = wire.MAGIC_ENVELOPE + (9).to_bytes(4, "little") + len(body).to_bytes(4, "little") + body
        self.assertEqual(wire.decode_envelope(payload),
                         [wire.JsonMessage("A", {"x": 1}), wire.JsonMessage("B", {})])

    def test_truncated(self):
        with self.assertRaises(wire.WireError):
            wire.decode_envelope(wire.encode_json("A")[:-3])


if __name__ == "__main__":
    unittest.main()
