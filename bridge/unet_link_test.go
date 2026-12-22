package main

import (
	"bytes"
	"encoding/binary"
	"net"
	"testing"
	"time"

	"playlink-bridge/pagelink/server"
	"playlink-bridge/unet"
)

func hlapiFrame(m unet.Message) []byte {
	b := binary.LittleEndian.AppendUint16(nil, uint16(len(m.Payload)))
	b = binary.LittleEndian.AppendUint16(b, m.Type)
	return append(b, m.Payload...)
}

func TestFranticsMessagesPassBothWays(t *testing.T) {
	withGame(t, gameFrantics)
	console, err := unet.ListenConsole(net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer console.Close()
	page := startBridge(t, console.Port(), 0)

	if err := page.Hello("device-uid-1"); err != nil {
		t.Fatal(err)
	}
	if f := nextFrame(t, page); f.T != "joined" {
		t.Fatalf("expected joined, got %q %s", f.T, f.Text)
	}

	send := func(id int32, m unet.Message) {
		frames, err := server.EncodeChunks(id, hlapiFrame(m))
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range frames {
			if err := page.SendBinary(f); err != nil {
				t.Fatal(err)
			}
		}
	}
	receive := func() unet.Message {
		select {
		case m := <-console.Messages:
			return m
		case <-time.After(5 * time.Second):
			t.Fatal("the console received nothing")
		}
		return unet.Message{}
	}

	// page -> console, reliable and unreliable, then a photo-sized message
	send(unetReliable, unet.Message{Type: 25500, Payload: []byte("hello")})
	if m := receive(); m.Type != 25500 || string(m.Payload) != "hello" {
		t.Fatalf("console got %d %q", m.Type, m.Payload)
	}
	send(unetUnreliable, unet.Message{Type: 1207, Payload: []byte{1, 2, 3, 4, 0}})
	if m := receive(); m.Type != 1207 || len(m.Payload) != 5 {
		t.Fatalf("console got %d %x", m.Type, m.Payload)
	}
	photo := bytes.Repeat([]byte{0xD8}, 9000)
	send(unetReliable, unet.Message{Type: 108, Payload: photo})
	if m := receive(); m.Type != 108 || !bytes.Equal(m.Payload, photo) {
		t.Fatalf("console got %d, %d bytes", m.Type, len(m.Payload))
	}

	// console -> page
	console.Send(unet.Message{Type: 25503, Payload: []byte{1, 0, 4, 0, 'C', 'u', 's', 't', 0, 0, 1}})
	f := nextFrame(t, page)
	want := hlapiFrame(unet.Message{Type: 25503, Payload: []byte{1, 0, 4, 0, 'C', 'u', 's', 't', 0, 0, 1}})
	if f.TransferID != unetReliable || !bytes.Equal(f.Data, want) {
		t.Fatalf("page got transfer %d %x", f.TransferID, f.Data)
	}
}

func TestFranticsPhonesShareOneAddress(t *testing.T) {
	own, added := net.IPv4(127, 0, 0, 1), net.IPv4(127, 0, 0, 2)
	pick := func(g *gameProfile, ips ...net.IP) net.IP {
		withGame(t, g)
		b := newBridge(bridgeConfig{playerIPs: ips}, nil)
		b.ipInUse[own.String()] = &player{uid: "first"}
		return b.pickIP("second")
	}
	if ip := pick(gameFrantics, own); !own.Equal(ip) {
		t.Fatalf("the second phone got %v", ip)
	}
	if ip := pick(gameThatsYou, own); ip != nil {
		t.Fatalf("That's You! takes one player per address, the second phone got %v", ip)
	}
	for _, g := range []*gameProfile{gameFrantics, gameThatsYou} {
		if ip := pick(g, own, added); !added.Equal(ip) {
			t.Fatalf("%s: a free address was there, the second phone got %v", g.id, ip)
		}
	}
}
