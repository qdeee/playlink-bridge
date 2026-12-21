package main

import (
	"bytes"
	"encoding/hex"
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

func unhex(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// Packets recorded between the original Knowledge is Power app and a PS4
// (the device id is replaced with a made-up one).
func TestKnowledgeIsPowerMatchesTheCapture(t *testing.T) {
	withGame(t, gameKnowledge)

	join := unhex(t, "0c89e8846103f41b2400000030303030303030302d303030302d343030302d383030302d303030303030303030303031")
	if got := encodeJoinRequest(0x1b, "00000000-0000-4000-8000-000000000001"); !bytes.Equal(got, join) {
		t.Fatalf("join request\n got %x\nwant %x", got, join)
	}
	if !bytes.HasPrefix(unhex(t, "4edd96663b274f1b"), game.joinResponse) {
		t.Fatal("join response magic does not match the capture")
	}

	part := unhex(t, "ae7f0300000001000000000000005b000000000000003329b1e2ffff510000007b2254797065537472696e67223a22496e7465726661636556657273696f6e4d657373616765222c22496e7465726661636556657273696f6e223a224b49505f323031362d31312d31342d31323232227d")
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
	const want = `{"TypeString":"InterfaceVersionMessage","InterfaceVersion":"KIP_2016-11-14-1222"}`
	if len(segs) != 1 || segs[0].id != jsonTransferID || string(segs[0].data) != want {
		t.Fatalf("message: %+v", segs)
	}
	if got := encodeMessage(jsonTransferID, []byte(want)); !bytes.Equal(got, p.data) {
		t.Fatalf("message does not re-encode\n got %x\nwant %x", got, p.data)
	}

	ack := unhex(t, "8a33ffffffff0000000000000000000000000000000000000000000000000000000000000000")
	if got := encodeAck(ackOf(-1)); !bytes.Equal(got, ack) {
		t.Fatalf("heartbeat ack\n got %x\nwant %x", got, ack)
	}
}

func ackOf(id int32) ack { return ack{transferID: id} }

func TestKnowledgeIsPowerEndToEnd(t *testing.T) {
	withGame(t, gameKnowledge)
	TestPlayerJoinsAndExchangesMessagesAndContent(t)
}
