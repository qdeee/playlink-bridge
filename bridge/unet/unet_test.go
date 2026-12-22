package unet

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"net"
	"testing"
	"time"
)

func TestConnectAndPingLayout(t *testing.T) {
	got := hex.EncodeToString(encodeConnect(0x1234, 0xABCD))
	if want := "0000011234abcd000100000100030" + "08b8c60b5"; got != want {
		t.Fatalf("connect\n got %s\nwant %s", got, want)
	}
	p := ping{packetID: 2, session: 0x1234, connID: 1, peerConnID: 1, sentAt: 0xBEEF, echo: 0x10203, delay: 0x40, peerSession: 0xABCD}
	b := encodePing(p)
	if len(b) != pingSize {
		t.Fatalf("ping is %d bytes", len(b))
	}
	// The peer's session id is the one little-endian field.
	if want := "00000400021234000100010000beef00010203000000400000cdab"; hex.EncodeToString(b) != want {
		t.Fatalf("ping\n got %x\nwant %s", b, want)
	}
	if back, err := decodePing(b); err != nil || back != p {
		t.Fatalf("ping round trip: %+v %v", back, err)
	}
	if r := disconnectReason([]byte{0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 10}); r != 10 {
		t.Fatalf("disconnect reason %d", r)
	}
}

// The second player's connection has number 2 on the console: packets that
// still say 1 are ignored there.
func TestSecondPlayerNamesItsConnection(t *testing.T) {
	console, err := ListenConsole(net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer console.Close()
	console.ConnID = 2
	c, err := Dial(Config{LocalIP: net.IPv4(127, 0, 0, 1), Console: &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: console.Port()}})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	c.Send(Message{Type: 25500, Payload: []byte("hello")})
	select {
	case m := <-console.Messages:
		if m.Type != 25500 || string(m.Payload) != "hello" {
			t.Fatalf("got %+v", m)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the console never took the hello")
	}
}

func TestDataPacketRoundTrip(t *testing.T) {
	h := header{conn: 1, packetID: 7, session: 9, ackBase: 32, ackMask: 0xFF800000}
	items := []item{
		{reliable: true, id: 4, channel: 0, content: []byte{4, 1, 2, 3}},
		{reliable: true, id: 5, channel: 0, content: bytes.Repeat([]byte{5}, 300)}, // two-byte length
		{channel: 1, content: []byte{0, 9, 9}},
	}
	b := encodeData(h, items)
	// Each reliable item has its own wrapper: 0xFF, length, id, channel, length.
	if b[12] != reliableBlock || b[13] != 8 || b[22] != reliableBlock {
		t.Fatalf("reliable items not wrapped one by one: %x", b[:24])
	}
	h2, back, err := decodeData(b)
	if err != nil || h2 != h || len(back) != 3 {
		t.Fatalf("decode: %+v %d %v", h2, len(back), err)
	}
	for i := range items {
		if back[i].reliable != items[i].reliable || back[i].id != items[i].id ||
			back[i].channel != items[i].channel || !bytes.Equal(back[i].content, items[i].content) {
			t.Fatalf("item %d: %+v", i, back[i])
		}
	}
	if ids := h.acked(); len(ids) != 9 || ids[0] != 1 || ids[8] != 9 {
		t.Fatalf("acked %v", ids)
	}
}

func TestCombinedItem(t *testing.T) {
	// One reliable id holding two messages: order byte once, then each
	// message with its own length.
	m1 := appendMessage(nil, Message{Type: 111, Payload: []byte{1, 2}})
	m2 := appendMessage(nil, Message{Type: 112})
	sub := append([]byte{0x31}, appendLen(nil, len(m1))...)
	sub = append(sub, m1...)
	sub = append(append(sub, appendLen(nil, len(m2))...), m2...)
	block := []byte{0x00, 0x31, combined, 0}
	block = append(appendLen(block, len(sub)), sub...)
	b := header{conn: 1}.append(nil)
	b = append(appendLen(append(b, reliableBlock), len(block)), block...)
	_, items, err := decodeData(b)
	if err != nil || len(items) != 2 {
		t.Fatalf("%d items, %v", len(items), err)
	}
	for i, m := range [][]byte{m1, m2} {
		if items[i].id != 0x31 || !bytes.Equal(items[i].content, append([]byte{0x31}, m...)) {
			t.Fatalf("item %d: %+v", i, items[i])
		}
	}
}

func TestAckHeaderFollowsTheOriginalRule(t *testing.T) {
	l := newLink(time.Now(), func([]byte) {}, func(Message) {})
	if h := l.ackHeader(); h.ackBase != 32 || h.ackMask != 0 {
		t.Fatalf("nothing received: %d %032b", h.ackBase, h.ackMask)
	}
	for id := uint16(1); id <= 9; id++ {
		l.received[id], l.recvMax = true, id
	}
	if h := l.ackHeader(); h.ackBase != 32 || h.ackMask != 0xFF800000 {
		t.Fatalf("1..9: %d %032b", h.ackBase, h.ackMask)
	}
	l.received = map[uint16]bool{}
	l.nextDeliver = 259
	for id := uint16(233); id <= 258; id++ {
		l.received[id] = true
	}
	l.recvMax = 258
	if h := l.ackHeader(); h.ackBase != 264 || h.ackMask != 0xFFFFFFC0 {
		t.Fatalf("..258: %d %032b", h.ackBase, h.ackMask)
	}
}

func TestFragmentsRoundTrip(t *testing.T) {
	payload := make([]byte, 8333)
	for i := range payload {
		payload[i] = byte(i * 7)
	}
	parts := encodeContents(Message{Type: 108, Payload: payload})
	if len(parts) != 7 {
		t.Fatalf("%d parts", len(parts))
	}
	for i, p := range parts {
		if len(p)+1 > maxContent {
			t.Fatalf("part %d is %d bytes", i, len(p))
		}
	}
	var r reassembler
	var got []Message
	for _, p := range parts {
		msgs, err := splitMessages(p)
		if err != nil {
			t.Fatal(err)
		}
		whole, err := r.add(msgs)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, whole...)
	}
	if len(got) != 1 || got[0].Type != 108 || !bytes.Equal(got[0].Payload, payload) {
		t.Fatalf("reassembled %d messages", len(got))
	}
	if small := encodeContents(Message{Type: 25501, Payload: []byte("Cust")}); len(small) != 1 {
		t.Fatalf("small message cut into %d", len(small))
	}
}

// pair wires a client link to a console-side link through a lossy medium.
type pair struct {
	now              time.Time
	client, console  *link
	toConsole, toCli [][]byte
	gotC, gotS       []Message
	n                int
	drop             func(n int) bool
}

func newPair(drop func(int) bool) *pair {
	p := &pair{now: time.Unix(1000, 0), drop: drop}
	p.client = newLink(p.now, func(b []byte) { p.toConsole = append(p.toConsole, append([]byte(nil), b...)) },
		func(m Message) { p.gotC = append(p.gotC, copyMsg(m)) })
	p.console = newLink(p.now, func(b []byte) { p.toCli = append(p.toCli, append([]byte(nil), b...)) },
		func(m Message) { p.gotS = append(p.gotS, copyMsg(m)) })
	return p
}

func copyMsg(m Message) Message {
	return Message{Type: m.Type, Payload: append([]byte(nil), m.Payload...)}
}

// step advances 10 ms. The console side answers a connect request with a
// ping, which is how the real console accepts a phone.
func (p *pair) step() {
	p.now = p.now.Add(10 * time.Millisecond)
	p.client.tick(p.now)
	p.console.tick(p.now)
	in, out := p.toConsole, p.toCli
	p.toConsole, p.toCli = nil, nil
	for _, b := range in {
		p.n++
		if p.drop(p.n) {
			continue
		}
		if b[0] == 0 && b[1] == 0 && b[2] == pktConnect && !p.console.connected {
			p.console.connected = true
			p.console.peerSession = uint16(b[5])<<8 | uint16(b[6])
			p.console.sendPing(p.now)
			continue
		}
		p.console.onDatagram(b, p.now)
		if p.n%5 == 0 {
			p.console.onDatagram(b, p.now) // duplicate
		}
	}
	for _, b := range out {
		p.n++
		if p.drop(p.n) {
			continue
		}
		p.client.onDatagram(b, p.now)
	}
}

func TestLinkDeliversInOrderDespiteLossAndDuplicates(t *testing.T) {
	p := newPair(func(n int) bool { return n%3 == 0 })
	for i := 0; i < 200 && !p.client.connected; i++ {
		p.step()
	}
	if !p.client.connected {
		t.Fatal("never connected")
	}
	big := bytes.Repeat([]byte("frantics"), 1500)
	var want []Message
	for i := 0; i < 60; i++ {
		m := Message{Type: uint16(1000 + i), Payload: []byte(fmt.Sprintf("message %d", i))}
		if i == 30 {
			m.Payload = big
		}
		want = append(want, m)
		p.client.send(m)
		p.console.send(m)
	}
	for i := 0; i < 3000 && (len(p.gotS) < len(want) || len(p.gotC) < len(want)); i++ {
		p.step()
	}
	for i := 0; i < 200; i++ { // let the last acknowledgements through
		p.step()
	}
	for _, got := range [][]Message{p.gotS, p.gotC} {
		if len(got) != len(want) {
			t.Fatalf("delivered %d of %d", len(got), len(want))
		}
		for i := range want {
			if got[i].Type != want[i].Type || !bytes.Equal(got[i].Payload, want[i].Payload) {
				t.Fatalf("message %d out of order or wrong: type %d", i, got[i].Type)
			}
		}
	}
	if len(p.client.flight) != 0 || len(p.console.flight) != 0 {
		t.Fatalf("still in flight: %d, %d", len(p.client.flight), len(p.console.flight))
	}
}

func TestUnreliableMessagesArrive(t *testing.T) {
	p := newPair(func(int) bool { return false })
	for i := 0; i < 50 && !p.client.connected; i++ {
		p.step()
	}
	// The medium duplicates every fifth packet; a stale or repeated
	// unreliable message is dropped, as on a sequenced channel.
	for i := 0; i < 12; i++ {
		p.client.sendUnreliable(Message{Type: 1207, Payload: []byte{byte(i)}})
		p.step()
	}
	if len(p.gotS) != 12 {
		t.Fatalf("got %d of 12", len(p.gotS))
	}
	for i, m := range p.gotS {
		if m.Payload[0] != byte(i) {
			t.Fatalf("message %d is %d", i, m.Payload[0])
		}
	}
}

func TestConnOverUDP(t *testing.T) {
	console, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer console.Close()
	c, err := Dial(Config{LocalIP: net.IPv4(127, 0, 0, 1), Console: console.LocalAddr().(*net.UDPAddr)})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	// A console that accepts the connection, then echoes every message back
	// with its type plus one.
	go func() {
		var peer *net.UDPAddr
		var l *link
		buf := make([]byte, 2048)
		for {
			console.SetReadDeadline(time.Now().Add(10 * time.Millisecond))
			n, from, err := console.ReadFromUDP(buf)
			now := time.Now()
			if err == nil {
				b := buf[:n]
				if l == nil && b[0] == 0 && b[1] == 0 && b[2] == pktConnect {
					peer = from
					l = newLink(now, func(out []byte) { console.WriteToUDP(out, peer) }, func(m Message) {
						l.send(Message{Type: m.Type + 1, Payload: m.Payload})
					})
					l.connected, l.peerSession = true, uint16(b[5])<<8|uint16(b[6])
					l.sendPing(now)
				} else if l != nil {
					l.onDatagram(b, now)
				}
			} else if ne, ok := err.(net.Error); !ok || !ne.Timeout() {
				return
			}
			if l != nil {
				l.tick(now)
			}
		}
	}()

	timeout := time.After(5 * time.Second)
	next := func() Event {
		select {
		case ev := <-c.Events():
			return ev
		case <-timeout:
			t.Fatal("timed out")
		}
		return Event{}
	}
	if ev := next(); ev.Kind != Connected {
		t.Fatalf("first event %+v", ev)
	}
	c.Send(Message{Type: 25500, Payload: []byte("hello")})
	c.Send(Message{Type: 108, Payload: bytes.Repeat([]byte{0xD8}, 5000)})
	if ev := next(); ev.Kind != Received || ev.Message.Type != 25501 || string(ev.Message.Payload) != "hello" {
		t.Fatalf("echo %+v", ev)
	}
	if ev := next(); ev.Kind != Received || ev.Message.Type != 109 || len(ev.Message.Payload) != 5000 {
		t.Fatalf("large echo: type %d, %d bytes", ev.Message.Type, len(ev.Message.Payload))
	}
}
