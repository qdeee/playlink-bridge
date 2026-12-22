package unet

import (
	"math/rand"
	"time"
)

const (
	connectRetry = 500 * time.Millisecond
	pingInterval = 1500 * time.Millisecond
	resendAfter  = 300 * time.Millisecond
	// deadAfter is how long the other side may stay silent; it pings every 1.5 s.
	deadAfter = 10 * time.Second
	// inFlight caps unacknowledged reliable messages below the 32 ids one
	// acknowledgement covers, so an id older than the window is always acked.
	inFlight = 24

	reliableChannel   = 0
	unreliableChannel = 1
)

type outMsg struct {
	id       uint16
	content  []byte
	sentAt   time.Time
	everSent bool
}

// link is one end of a connection, without sockets or clocks of its own: the
// owner feeds it datagrams and ticks and gives it a function to send with. It
// is not safe for concurrent use. Message ids are counted without wrapping,
// which holds for 65535 reliable messages, far more than a game sends.
type link struct {
	out     func([]byte)
	deliver func(Message)
	start   time.Time

	session, peerSession uint16
	// Each side numbers its connections from 1. The console's number for this
	// one is 2 or more when others are (or a moment ago were) connected; it
	// ignores packets that do not name it.
	connID, peerConnID uint16
	nextPacket         uint16
	connected          bool
	closedReason       int // -1 while open

	// sending
	nextID     uint16
	queue      [][]byte // contents waiting for an id
	flight     []*outMsg
	unreliable [][]byte
	unrelOrder byte
	unrelSeen  bool
	unrelLast  byte

	// receiving
	received    map[uint16]bool
	recvMax     uint16
	nextDeliver uint16
	held        map[uint16][][]byte
	reasm       reassembler
	needAck     bool

	lastConnect, lastPing, lastHeard time.Time
	peerTime                         uint32
	peerTimeAt                       time.Time
}

func newLink(now time.Time, out func([]byte), deliver func(Message)) *link {
	return &link{
		out:          out,
		deliver:      deliver,
		start:        now,
		session:      uint16(1 + rand.Intn(0xFFFE)),
		connID:       1,
		peerConnID:   1,
		nextPacket:   uint16(rand.Intn(0x10000)),
		closedReason: -1,
		nextID:       1,
		received:     map[uint16]bool{},
		nextDeliver:  1,
		held:         map[uint16][][]byte{},
		lastHeard:    now,
	}
}

func (l *link) packetID() uint16 {
	id := l.nextPacket
	l.nextPacket++
	return id
}

func (l *link) clock(now time.Time) uint32 { return uint32(now.Sub(l.start).Milliseconds()) + 1 }

// send queues a message on the reliable, ordered channel.
func (l *link) send(m Message) {
	l.queue = append(l.queue, encodeContents(m)...)
}

// sendUnreliable queues a message on the unreliable channel; it is dropped
// when it does not fit a packet.
func (l *link) sendUnreliable(m Message) {
	if c := appendMessage(nil, m); len(c) < maxContent {
		l.unreliable = append(l.unreliable, c)
	}
}

func (l *link) onDatagram(b []byte, now time.Time) {
	if len(b) < 3 {
		return
	}
	l.lastHeard = now
	if b[0] == 0 && b[1] == 0 {
		switch b[2] {
		case pktPing:
			p, err := decodePing(b)
			if err != nil || p.peerSession != l.session {
				return
			}
			l.peerTime, l.peerTimeAt = p.sentAt, now
			if !l.connected {
				l.connected = true
				l.peerSession = p.session
				if p.connID != 0 {
					l.peerConnID = p.connID
				}
				l.sendPing(now)
			}
		case pktDisconnect:
			l.closedReason = disconnectReason(b)
		}
		return
	}
	if !l.connected {
		return
	}
	h, items, err := decodeData(b)
	if err != nil || h.session != l.peerSession {
		return
	}
	l.onAck(h)
	// The items of a combined message share an id and arrive in one packet;
	// an id seen in an earlier packet is a resend.
	fresh := map[uint16]bool{}
	for _, it := range items {
		if !it.reliable {
			// Sequenced: a message older than the last one is dropped.
			if len(it.content) == 0 || (l.unrelSeen && int8(it.content[0]-l.unrelLast) <= 0) {
				continue
			}
			l.unrelSeen, l.unrelLast = true, it.content[0]
			l.deliverContent(it.content)
			continue
		}
		l.needAck = true
		if it.id < l.nextDeliver || (l.received[it.id] && !fresh[it.id]) {
			continue
		}
		fresh[it.id] = true
		l.received[it.id] = true
		l.held[it.id] = append(l.held[it.id], it.content)
		if it.id > l.recvMax {
			l.recvMax = it.id
		}
	}
	for {
		contents, ok := l.held[l.nextDeliver]
		if !ok {
			break
		}
		delete(l.held, l.nextDeliver)
		l.nextDeliver++
		for _, c := range contents {
			l.deliverContent(c)
		}
	}
	for id := range l.received {
		if id+2*ackWindow < l.recvMax {
			delete(l.received, id)
		}
	}
}

// deliverContent hands over the messages of one transport message, dropping
// its order byte.
func (l *link) deliverContent(c []byte) {
	if len(c) < 1 {
		return
	}
	msgs, err := splitMessages(c[1:])
	if err != nil {
		return
	}
	whole, _ := l.reasm.add(msgs)
	for _, m := range whole {
		l.deliver(m)
	}
}

func (l *link) onAck(h header) {
	acked := map[uint16]bool{}
	for _, id := range h.acked() {
		acked[id] = true
	}
	oldest := h.ackBase - ackWindow + 1
	kept := l.flight[:0]
	for _, m := range l.flight {
		if acked[m.id] || (h.ackBase >= ackWindow && m.id < oldest) {
			continue
		}
		kept = append(kept, m)
	}
	l.flight = kept
}

// ackHeader states which reliable ids arrived, as the original app does: the
// base is the highest id rounded up to a multiple of 8, and at least 32.
func (l *link) ackHeader() header {
	base := uint16(ackWindow)
	if r := (l.recvMax + 7) / 8 * 8; r > base {
		base = r
	}
	var mask uint32
	for i := 0; i < ackWindow; i++ {
		id := base - ackWindow + 1 + uint16(i)
		if l.received[id] || (id < l.nextDeliver && id > 0) {
			mask |= 1 << (31 - i)
		}
	}
	return header{conn: l.peerConnID, packetID: l.packetID(), session: l.session, ackBase: base, ackMask: mask}
}

func (l *link) sendPing(now time.Time) {
	var delay uint32
	if !l.peerTimeAt.IsZero() {
		delay = uint32(now.Sub(l.peerTimeAt).Milliseconds())
	}
	l.out(encodePing(ping{
		packetID: l.packetID(), session: l.session, connID: l.connID, peerConnID: l.peerConnID, sentAt: l.clock(now),
		echo: l.peerTime, delay: delay, peerSession: l.peerSession,
	}))
	l.lastPing = now
}

// tick sends whatever is due: a connect request, a ping, new and timed-out
// reliable messages, unreliable messages and acknowledgements.
func (l *link) tick(now time.Time) {
	if l.closedReason >= 0 {
		return
	}
	if !l.connected {
		if now.Sub(l.lastConnect) >= connectRetry {
			l.out(encodeConnect(l.packetID(), l.session))
			l.lastConnect = now
		}
		return
	}
	if now.Sub(l.lastPing) >= pingInterval {
		l.sendPing(now)
	}
	for len(l.queue) > 0 && len(l.flight) < inFlight {
		content := append([]byte{byte(l.nextID)}, l.queue[0]...)
		l.flight = append(l.flight, &outMsg{id: l.nextID, content: content})
		l.nextID++
		l.queue = l.queue[1:]
	}
	var batch []item
	size := headerSize
	flush := func() {
		if len(batch) > 0 {
			l.out(encodeData(l.ackHeader(), batch))
			l.needAck = false
		}
		batch, size = nil, headerSize
	}
	for _, m := range l.flight {
		if m.everSent && now.Sub(m.sentAt) < resendAfter {
			continue
		}
		n := reliableItemSize(len(m.content))
		if size+n > maxPacket {
			flush()
		}
		batch = append(batch, item{reliable: true, id: m.id, channel: reliableChannel, content: m.content})
		size += n
		m.sentAt, m.everSent = now, true
	}
	flush()
	for _, c := range l.unreliable {
		content := append([]byte{l.unrelOrder}, c...)
		l.unrelOrder++
		l.out(encodeData(l.ackHeader(), []item{{channel: unreliableChannel, content: content}}))
		l.needAck = false
	}
	l.unreliable = nil
	if l.needAck {
		l.out(l.ackHeader().append(nil))
		l.needAck = false
	}
}

// dead says why the link is over, or "" while it is alive.
func (l *link) dead(now time.Time) string {
	switch {
	case l.closedReason == 10:
		return "the console refused the connection settings (reason 10)"
	case l.closedReason >= 0:
		return "the console closed the connection"
	case now.Sub(l.lastHeard) > deadAfter && l.connected:
		return "the console stopped answering"
	case now.Sub(l.lastHeard) > deadAfter:
		return "no game answered"
	}
	return ""
}
