"""Runs the scripted player against a fake console on the loopback interface."""

import asyncio
import unittest

from playlink_bridge import wire
from playlink_bridge.player import Player

UID = "00000000-AAAA-BBBB-CCCC-000000000000"


class FakeConsole(asyncio.DatagramProtocol):
    """Speaks the console's side of the join sequence, starting at seq 3."""

    def __init__(self, client_port):
        self.client_port = client_port
        self.transport = None
        self.seq = 3
        self.acked = -1
        self.received = []          # JSON / binary messages from the player
        self.fragments = {}
        self.delivered = 0
        self.hello = None

    def connection_made(self, transport):
        self.transport = transport

    def send(self, payload):
        for packet in wire.encode_data(self.seq, payload):
            self.transport.sendto(packet, ("127.0.0.1", self.client_port))
        self.seq += 1

    def send_json(self, type_string, **fields):
        self.send(wire.encode_json(type_string, fields))

    def datagram_received(self, data, addr):
        packet = wire.decode_packet(data)
        if isinstance(packet, wire.Hello):
            first = self.hello is None
            self.hello = packet
            reply = wire.MAGIC_HELLO_REPLY + wire.HELLO_REPLY_CONST + bytes([packet.nonce])
            self.transport.sendto(reply, ("127.0.0.1", self.client_port))
            if first:
                self.send_json("InterfaceVersionMessage", InterfaceVersion="KIP_2016-11-14-1222")
                self.send_json("SessionStateMessage", SessionID=1)
        elif isinstance(packet, wire.Ack):
            self.acked = max(self.acked, packet.seq)
        elif isinstance(packet, wire.Fragment):
            if packet.seq > self.delivered:
                parts = self.fragments.setdefault(packet.seq, {})
                parts[packet.index] = packet.data
                if len(parts) == packet.count and packet.seq == self.delivered + 1:
                    self.delivered = packet.seq
                    payload = b"".join(parts[i] for i in range(packet.count))
                    for message in wire.decode_envelope(payload):
                        self.received.append(message)
                        self.on_message(message)
            self.transport.sendto(wire.encode_ack(self.delivered), ("127.0.0.1", self.client_port))

    def on_message(self, message):
        if isinstance(message, wire.BinaryMessage):
            return
        if message.type == "ClientRequestPlayerIDMessage":
            self.send_json("AssignPlayerIDAndSlotMessage", PlayerID=2, SlotID=0, UDPPortOffset=0,
                           DisplayName="Player 1", PSNID="someone")
            self.send_json("ResourceRequirementsMessage", Requirements=[])
            self.send_json("ClientQuizCommandMessage", action=31, time=0.0)
        elif message.type == "KnowledgeIsPower.ClientRequestAvatarStatusMessage":
            self.send_json("KnowledgeIsPower.ServerAvatarStatusMessage", AvatarID="COWGIRL", Available=False)
            self.send_json("KnowledgeIsPower.ServerAvatarStatusMessage", AvatarID="SPACEMAN", Available=True)
        elif message.type == "KnowledgeIsPower.ClientRequestAvatarMessage":
            self.send_json("KnowledgeIsPower.ServerAvatarRequestResponseMessage",
                           RequestID=message.fields["RequestID"], AvatarID=message.fields["AvatarID"],
                           Available=True)


def free_udp_port():
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class JoinTest(unittest.IsolatedAsyncioTestCase):
    async def test_join_with_photo(self):
        loop = asyncio.get_running_loop()
        client_port, server_port = free_udp_port(), free_udp_port()
        transport, console = await loop.create_datagram_endpoint(
            lambda: FakeConsole(client_port), local_addr=("127.0.0.1", server_port))
        photo = b"\xff\xd8" + bytes(range(256)) * 20      # spans several fragments
        player = Player("127.0.0.1", UID, "Тест", avatar="COWGIRL", photo=photo,
                        listen_port=client_port, server_port=server_port)
        await player.start()
        try:
            for _ in range(100):
                if player.in_lobby and not player.connection._unacked:
                    break
                await asyncio.sleep(0.05)
            self.assertTrue(player.in_lobby)
            self.assertEqual(console.hello.uid, UID)
            self.assertEqual((player.player_id, player.slot_id), (2, 0))
            self.assertEqual(player.avatar, "SPACEMAN")     # COWGIRL was taken

            types = [m.type if isinstance(m, wire.JsonMessage) else "binary" for m in console.received]
            self.assertEqual(types, [
                "ClientRequestPlayerIDMessage",
                "AllResourcesReceivedMessage",
                "KnowledgeIsPower.ClientRequestAvatarStatusMessage",
                "DeviceInfoMessage",
                "KnowledgeIsPower.ClientRequestAvatarMessage",
                "ClientImageResourceContentTransferMessage",
                "binary",
                "ClientPlayerProfileMessage",
            ])
            announce, image, profile = console.received[5:8]
            self.assertEqual(image.transfer_id, announce.fields["TransferID"])
            self.assertEqual(image.data, photo)
            self.assertEqual(profile.fields["playerName"], "Тест")
            self.assertEqual(profile.fields["uppercasePlayerName"], "ТЕСТ")
            self.assertEqual(profile.fields["playerCardId"], "SPACEMAN")
            # Everything the console sent (seq 3 onwards) was acknowledged.
            await asyncio.sleep(0.2)
            self.assertEqual(console.acked, console.seq - 1)
        finally:
            await player.close()
            transport.close()


if __name__ == "__main__":
    unittest.main()
