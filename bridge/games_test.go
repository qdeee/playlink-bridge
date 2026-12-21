package main

import (
	"bytes"
	"encoding/binary"
	"os"
	"testing"
)

// Tests that do not say otherwise run as a bridge started for That's You!.
func TestMain(m *testing.M) {
	game = gameThatsYou
	os.Exit(m.Run())
}

// withGame runs a test body as if the bridge had been started for g.
func withGame(t *testing.T, g *gameProfile) {
	t.Helper()
	old := game
	game = g
	t.Cleanup(func() { game = old })
}

// Knowledge is Power's packets, assembled field by field from the layout in
// docs/protocol.md (sections 1.3 to 1.6) with this game's magic bytes.
func TestKnowledgeIsPowerPacketLayout(t *testing.T) {
	withGame(t, gameKnowledge)
	cat := func(parts ...[]byte) []byte { return bytes.Join(parts, nil) }
	le32 := func(v uint32) []byte { return binary.LittleEndian.AppendUint32(nil, v) }

	// join request: magic, nonce, u32 length, device id
	const uid = "00000000-0000-4000-8000-000000000001"
	join := cat([]byte{0x0C, 0x89, 0xE8, 0x84, 0x61, 0x03, 0xF4}, []byte{0x1b}, le32(uint32(len(uid))), []byte(uid))
	if got := encodeJoinRequest(0x1b, uid); !bytes.Equal(got, join) {
		t.Fatalf("join request\n got %x\nwant %x", got, join)
	}
	// join response: magic, then the nonce
	if !bytes.HasPrefix(cat([]byte{0x4E, 0xDD, 0x96, 0x66, 0x3B, 0x27, 0x4F}, []byte{0x1b}), game.joinResponse) {
		t.Fatal("join response magic")
	}

	// a message: magic, transfer id, u32 length, then the JSON
	jsonID := int32(jsonTransferID)
	const want = `{"TypeString":"InterfaceVersionMessage","InterfaceVersion":"KIP_2016-11-14-1222"}`
	msg := cat([]byte{0x33, 0x29}, le32(uint32(jsonID)), le32(uint32(len(want))), []byte(want))
	// carried in one data part: magic, transfer id, part count, index, length, offset, payload
	part := cat([]byte{0xAE, 0x7F}, le32(3), le32(1), le32(0), le32(uint32(len(msg))), le32(0), msg)
	p, err := decodeDataPart(part)
	if err != nil {
		t.Fatal(err)
	}
	if p.transferID != 3 || p.numParts != 1 || p.index != 0 || p.offset != 0 {
		t.Fatalf("data part header: %+v", p)
	}
	if got := encodeDataPart(p); !bytes.Equal(got, part) {
		t.Fatalf("data part does not re-encode\n got %x\nwant %x", got, part)
	}
	segs, err := decodeMessage(p.data)
	if err != nil {
		t.Fatal(err)
	}
	if len(segs) != 1 || segs[0].id != jsonTransferID || string(segs[0].data) != want {
		t.Fatalf("message: %+v", segs)
	}
	if got := encodeMessage(jsonTransferID, []byte(want)); !bytes.Equal(got, p.data) {
		t.Fatalf("message does not re-encode\n got %x\nwant %x", got, p.data)
	}

	// heartbeat ack: shared magic, transfer id -1, no missing parts
	heartbeat := cat([]byte{0x8A, 0x33}, le32(0xFFFFFFFF), make([]byte, ackSize-6))
	if got := encodeAck(ackOf(-1)); !bytes.Equal(got, heartbeat) {
		t.Fatalf("heartbeat ack\n got %x\nwant %x", got, heartbeat)
	}
}

func ackOf(id int32) ack { return ack{transferID: id} }

func TestKnowledgeIsPowerEndToEnd(t *testing.T) {
	withGame(t, gameKnowledge)
	TestPlayerJoinsAndExchangesMessagesAndContent(t)
}
