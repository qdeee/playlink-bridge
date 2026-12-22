package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"net"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"playlink-bridge/pagelink/client"
	"playlink-bridge/pagelink/server"
)

// --- codec -------------------------------------------------------------------

func TestJoinRequestLayout(t *testing.T) {
	b := encodeJoinRequest(0x2A, "abc")
	want := append(append([]byte{}, game.joinRequest...), 0x2A, 3, 0, 0, 0, 'a', 'b', 'c')
	if !bytes.Equal(b, want) {
		t.Fatalf("got %x want %x", b, want)
	}
	nonce, uid, ok := decodeJoinRequest(b)
	if !ok || nonce != 0x2A || uid != "abc" {
		t.Fatalf("decoded %v %q %v", nonce, uid, ok)
	}
}

func TestDataPartAndAckLayout(t *testing.T) {
	b := encodeDataPart(dataPart{transferID: 7, numParts: 3, index: 2, offset: 2004, data: []byte{1, 2, 3}})
	if len(b) != partHeaderSize+3 || !bytes.Equal(b[:2], game.data) {
		t.Fatalf("bad part %x", b)
	}
	for i, want := range []uint32{7, 3, 2, 3, 2004} {
		if got := binary.LittleEndian.Uint32(b[2+4*i:]); got != want {
			t.Fatalf("header field %d = %d, want %d", i, got, want)
		}
	}
	p, err := decodeDataPart(b)
	if err != nil || p.transferID != 7 || p.numParts != 3 || p.index != 2 || p.offset != 2004 || !bytes.Equal(p.data, []byte{1, 2, 3}) {
		t.Fatalf("decoded %+v %v", p, err)
	}
	for _, bad := range [][]byte{b[:10], encodeDataPart(dataPart{transferID: 1, numParts: 1, index: 1, data: []byte{1}}),
		encodeDataPart(dataPart{transferID: 1, numParts: 1, index: 0})} {
		if _, err := decodeDataPart(bad); err == nil {
			t.Fatalf("accepted a bad part %x", bad)
		}
	}

	a := ack{transferID: -1}
	if e := encodeAck(a); len(e) != ackSize || !bytes.Equal(e[:6], []byte{0x8A, 0x33, 0xFF, 0xFF, 0xFF, 0xFF}) {
		t.Fatalf("bad ack %x", e)
	}
	a = ack{transferID: 9}
	a.missing[1] = 1 << 3 // part 67
	d, err := decodeAck(encodeAck(a))
	if err != nil || d != a || !d.isMissing(67) || d.isMissing(66) || d.complete() {
		t.Fatalf("ack round trip %+v %v", d, err)
	}
}

func TestMessageAndBatch(t *testing.T) {
	js := []byte(`{"TypeString":"X"}`)
	m := encodeMessage(jsonTransferID, js)
	if !bytes.Equal(m[:6], []byte{0x31, 0x54, 0xB1, 0xE2, 0xFF, 0xFF}) {
		t.Fatalf("bad header %x", m[:6])
	}
	segs, err := decodeMessage(m)
	if err != nil || len(segs) != 1 || segs[0].id != jsonTransferID || !bytes.Equal(segs[0].data, js) {
		t.Fatalf("%+v %v", segs, err)
	}
	batch := encodeBatch(6, []segment{{jsonTransferID, js}, {5, []byte{9, 9, 9}}})
	segs, err = decodeMessage(batch)
	if err != nil || len(segs) != 2 || segs[0].id != jsonTransferID || segs[1].id != 5 || !bytes.Equal(segs[1].data, []byte{9, 9, 9}) {
		t.Fatalf("%+v %v", segs, err)
	}
	if overhead := len(batch) - 10 - len(js) - 3; overhead != 22 {
		t.Fatalf("batch overhead %d, the protocol notes say 22", overhead)
	}
	if _, err := decodeMessage(batch[:len(batch)-1]); err == nil {
		t.Fatal("accepted a truncated batch")
	}
}

// --- reliability over a lossy link ---------------------------------------------

func TestReliableSurvivesLossAndDuplicates(t *testing.T) {
	var got [][]byte
	var a, b *reliable
	drop := 0
	now := time.Unix(1000, 0)
	lossy := func(to **reliable) func([]byte) {
		return func(d []byte) {
			drop++
			if drop%3 == 0 { // every third datagram is lost
				return
			}
			d = append([]byte(nil), d...)
			(*to).onDatagram(d, now)
			if drop%5 == 0 { // and some arrive twice
				(*to).onDatagram(d, now)
			}
		}
	}
	a = newReliable(1, lossy(&b), func([]byte) {})
	b = newReliable(1, lossy(&a), func(m []byte) { got = append(got, append([]byte(nil), m...)) })

	small := []byte("hello")
	big := bytes.Repeat([]byte{0xAB, 0xCD, 0xEF}, 20000) // 60 parts
	a.send(small)
	a.send(big)
	for i := 0; i < 4000 && a.pending() > 0; i++ {
		now = now.Add(20 * time.Millisecond)
		a.tick(now)
		b.tick(now)
	}
	if a.pending() != 0 {
		t.Fatalf("%d transfers never completed", a.pending())
	}
	if len(got) != 2 || !bytes.Equal(got[0], small) || !bytes.Equal(got[1], big) {
		t.Fatalf("delivered %d messages", len(got))
	}
}

// --- end to end: page emulator <-> bridge <-> fake console -----------------------

type fakeConsole struct {
	t         *testing.T
	conn      *net.UDPConn
	phonePort int
	refuse    byte

	mu       sync.Mutex
	rel      *reliable
	joinedBy string
	messages chan []byte // complete network messages from the phone side
	done     chan struct{}
}

func startFakeConsole(t *testing.T, phonePort int, refuse byte) *fakeConsole {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	c := &fakeConsole{t: t, conn: conn, phonePort: phonePort, refuse: refuse,
		messages: make(chan []byte, 16), done: make(chan struct{})}
	phone := &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: phonePort}
	c.rel = newReliable(3, func(d []byte) { conn.WriteToUDP(d, phone) },
		func(m []byte) { c.messages <- append([]byte(nil), m...) })
	go func() {
		buf := make([]byte, 2048)
		for {
			n, _, err := conn.ReadFromUDP(buf)
			if err != nil {
				return
			}
			d := append([]byte(nil), buf[:n]...)
			if nonce, uid, ok := decodeJoinRequest(d); ok {
				if c.refuse != 0 {
					conn.WriteToUDP(append(append([]byte{}, game.joinRefuse...), c.refuse), phone)
					continue
				}
				c.mu.Lock()
				c.joinedBy = uid
				c.mu.Unlock()
				// The console answers to the phone's listen port, not to the source port.
				conn.WriteToUDP(append(append([]byte{}, game.joinResponse...), nonce), phone)
				continue
			}
			c.mu.Lock()
			c.rel.onDatagram(d, time.Now())
			c.mu.Unlock()
		}
	}()
	go func() {
		tick := time.NewTicker(10 * time.Millisecond)
		defer tick.Stop()
		for {
			select {
			case <-c.done:
				return
			case now := <-tick.C:
				c.mu.Lock()
				c.rel.tick(now)
				c.mu.Unlock()
			}
		}
	}()
	t.Cleanup(func() { close(c.done); conn.Close() })
	return c
}

func (c *fakeConsole) port() int { return c.conn.LocalAddr().(*net.UDPAddr).Port }

func (c *fakeConsole) send(message []byte) {
	c.mu.Lock()
	c.rel.send(message)
	c.mu.Unlock()
}

func (c *fakeConsole) next() []byte {
	select {
	case m := <-c.messages:
		return m
	case <-time.After(5 * time.Second):
		c.t.Fatal("the console received nothing")
		return nil
	}
}

func freeUDPPort(t *testing.T) int {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).Port
}

// startBridge runs a bridge on loopback and returns a connected page emulator.
func startBridge(t *testing.T, consolePort, phonePort int) *client.Client {
	return startBridgeWith(t, consolePort, phonePort, []net.IP{net.IPv4(127, 0, 0, 1)})
}

func startBridgeWith(t *testing.T, consolePort, phonePort int, playerIPs []net.IP) *client.Client {
	srv, err := server.Start(server.Config{LANIP: "127.0.0.1", CertPath: filepath.Join(t.TempDir(), "cert.pem")})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		newBridge(bridgeConfig{
			consoleIP: net.IPv4(127, 0, 0, 1), playerIPs: playerIPs,
			consolePort: consolePort, listenPort: phonePort,
		}, srv).run(ctx)
	}()
	t.Cleanup(func() { cancel(); <-done; srv.Stop() })

	joinURL, err := srv.JoinURL("https://page.example/")
	if err != nil {
		t.Fatal(err)
	}
	_, params, err := client.ParseJoinURL(joinURL)
	if err != nil {
		t.Fatal(err)
	}
	dialCtx, dialCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer dialCancel()
	page, err := client.Dial(dialCtx, params, client.Options{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { page.Close() })
	return page
}

// nextFrame skips pings.
func nextFrame(t *testing.T, page *client.Client) client.Frame {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	for {
		f, err := page.Next(ctx)
		if err != nil {
			t.Fatalf("no frame from the bridge: %v", err)
		}
		if f.T != "ping" {
			return f
		}
	}
}

func TestPlayerJoinsAndExchangesMessagesAndContent(t *testing.T) {
	phonePort := freeUDPPort(t)
	console := startFakeConsole(t, phonePort, 0)
	page := startBridge(t, console.port(), phonePort)

	if err := page.Hello("device-uid-1"); err != nil {
		t.Fatal(err)
	}
	if f := nextFrame(t, page); f.T != "joined" {
		t.Fatalf("expected joined, got %q %s", f.T, f.Text)
	}
	console.mu.Lock()
	uid := console.joinedBy
	console.mu.Unlock()
	if uid != "device-uid-1" {
		t.Fatalf("console saw uid %q", uid)
	}

	// console -> page: JSON
	version := []byte(`{"TypeString":"InterfaceVersionMessage","InterfaceVersion":"2016-07-12-1645"}`)
	console.send(encodeMessage(jsonTransferID, version))
	if f := nextFrame(t, page); f.T != "msg" || !bytes.Equal(f.JSON, version) {
		t.Fatalf("page got %q %s", f.T, f.Text)
	}

	// page -> console: JSON, byte for byte
	request := []byte(`{"TypeString":"ClientRequestPlayerIDMessage","UID":"device-uid-1"}`)
	if err := page.SendMsg(request); err != nil {
		t.Fatal(err)
	}
	segs, err := decodeMessage(console.next())
	if err != nil || len(segs) != 1 || segs[0].id != jsonTransferID || !bytes.Equal(segs[0].data, request) {
		t.Fatalf("console got %+v %v", segs, err)
	}

	// page -> console: a photo travels as one batch (header, then bytes), like the app's
	header := []byte(`{"TypeString":"ClientImageResourceContentTransferMessage","TransferID":5,"ImageGUID":"g","ImgType":2}`)
	photo := bytes.Repeat([]byte{0xFF, 0xD8, 0x01, 0x02, 0x03}, 9000) // 45 KB, many parts
	if err := page.SendMsg(header); err != nil {
		t.Fatal(err)
	}
	if err := page.SendContent(5, photo); err != nil {
		t.Fatal(err)
	}
	raw := console.next()
	if outer := int32(binary.LittleEndian.Uint32(raw[2:])); outer != 6 {
		t.Fatalf("outer transfer id %d, want 6", outer)
	}
	segs, err = decodeMessage(raw)
	if err != nil || len(segs) != 2 || segs[0].id != jsonTransferID || !bytes.Equal(segs[0].data, header) ||
		segs[1].id != 5 || !bytes.Equal(segs[1].data, photo) {
		t.Fatalf("console got %d segments, err %v", len(segs), err)
	}

	// console -> page: a picture (header and bytes in one batch) arrives as a msg and a binary frame
	down := []byte(`{"TypeString":"ImageResourceContentTransferMessage","TransferID":9,"ImageGUID":"h","Acknowledge":true}`)
	picture := bytes.Repeat([]byte{7, 6, 5, 4}, 15000) // 60 KB
	console.send(encodeBatch(9, []segment{{jsonTransferID, down}, {9, picture}}))
	if f := nextFrame(t, page); f.T != "msg" || !bytes.Equal(f.JSON, down) {
		t.Fatalf("page got %q %s", f.T, f.Text)
	}
	if f := nextFrame(t, page); f.TransferID != 9 || !bytes.Equal(f.Data, picture) {
		t.Fatalf("page got transfer %d with %d bytes", f.TransferID, len(f.Data))
	}
}

func TestConsoleRefusalReachesThePage(t *testing.T) {
	phonePort := freeUDPPort(t)
	console := startFakeConsole(t, phonePort, 2)
	page := startBridge(t, console.port(), phonePort)
	if err := page.Hello("device-uid-2"); err != nil {
		t.Fatal(err)
	}
	f := nextFrame(t, page)
	if f.T != "refused" || !bytes.Contains(f.Text, []byte(`"reason":2`)) {
		t.Fatalf("expected refused with reason 2, got %q %s", f.T, f.Text)
	}
}

func TestNoAddressLeftReachesThePage(t *testing.T) {
	page := startBridgeWith(t, 0, 0, nil)
	if err := page.Hello("device-uid-3"); err != nil {
		t.Fatal(err)
	}
	if f := nextFrame(t, page); f.T != "refused" || !bytes.Contains(f.Text, []byte(`"reason":1000`)) {
		t.Fatalf("expected refused with reason 1000, got %q %s", f.T, f.Text)
	}
}
