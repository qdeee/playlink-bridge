package main

import (
	"encoding/binary"
	"net"
	"time"

	"playlink-bridge/unet"
)

// Transfer ids of the binary frames between the bridge and a UNET game's
// page. Each frame holds one HLAPI message as on the wire: u16 payload
// length, u16 type, payload (little-endian).
const (
	unetReliable   = 1 // both ways
	unetUnreliable = 2 // page -> console: tilt and stick streams
)

// unetLink joins a game that speaks Unity's UNET (Frantics). The bridge only
// carries the game's messages; the page builds and reads them.
type unetLink struct {
	uid     string
	verbose bool
	conn    *unet.Conn
	stop    chan struct{}
}

func startUnetLink(cfg linkConfig) (consoleLink, error) {
	port := cfg.consolePort
	if port == 0 {
		port = unet.ConsolePort
	}
	conn, err := unet.Dial(unet.Config{LocalIP: cfg.localIP, Console: &net.UDPAddr{IP: cfg.consoleIP, Port: port}})
	if err != nil {
		return nil, err
	}
	l := &unetLink{uid: cfg.uid, verbose: cfg.verbose, conn: conn, stop: make(chan struct{})}
	go l.pump(cfg.events)
	return l, nil
}

// pump turns the connection's events into the bridge's.
func (l *unetLink) pump(events chan<- linkEvent) {
	emit := func(ev linkEvent) bool {
		ev.link = l
		select {
		case events <- ev:
			return true
		case <-l.stop:
			return false
		}
	}
	for ev := range l.conn.Events() {
		var ok bool
		switch ev.Kind {
		case unet.Connected:
			ok = emit(linkEvent{kind: evJoined})
		case unet.Received:
			ok = emit(linkEvent{kind: evMessage, data: ev.Message})
		case unet.Closed:
			ok = emit(linkEvent{kind: evDead, detail: ev.Reason})
		}
		if !ok {
			return
		}
	}
}

func (l *unetLink) close() {
	close(l.stop)
	l.conn.Close()
}

func (l *unetLink) fromPageText([]byte) {} // pings only

func (l *unetLink) fromPageBinary(transferID int32, data []byte) {
	if len(data) < 4 || int(binary.LittleEndian.Uint16(data))+4 != len(data) {
		logf("%s: dropped a malformed message from the phone", l.uid)
		return
	}
	m := unet.Message{Type: binary.LittleEndian.Uint16(data[2:]), Payload: append([]byte(nil), data[4:]...)}
	if l.verbose && transferID == unetReliable {
		logf("%s -> console: type %d, %d bytes %x", l.uid, m.Type, len(m.Payload), m.Payload[:min(len(m.Payload), 24)])
	}
	switch transferID {
	case unetReliable:
		l.conn.Send(m)
	case unetUnreliable:
		l.conn.SendUnreliable(m)
	}
}

func (l *unetLink) toPage(ev linkEvent) []pageFrame {
	m := ev.data.(unet.Message)
	if l.verbose {
		logf("console -> %s: type %d, %d bytes %x", l.uid, m.Type, len(m.Payload), m.Payload[:min(len(m.Payload), 24)])
	}
	b := binary.LittleEndian.AppendUint16(nil, uint16(len(m.Payload)))
	b = binary.LittleEndian.AppendUint16(b, m.Type)
	return []pageFrame{{transferID: unetReliable, binary: append(b, m.Payload...)}}
}

func (l *unetLink) housekeeping(time.Time) {}
