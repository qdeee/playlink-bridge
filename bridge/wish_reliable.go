package main

import "time"

const (
	ackTimeout        = 500 * time.Millisecond
	heartbeatInterval = time.Second
	// The console keeps at most 100 undelivered datagrams per socket, so a
	// large upload is paced instead of sent in one burst.
	partsPerTick    = 24
	rememberedIDs   = 10
	maxInTransfers  = 16
	inTransferLimit = maxParts * 1024
)

type outTransfer struct {
	id       int32
	parts    [][]byte // encoded datagrams
	acked    []bool
	sent     []bool
	lastSend time.Time
}

type inTransfer struct {
	numParts int
	have     []bool
	got      int
	buf      []byte
	size     int
}

// reliable is the acknowledged-transfer layer on one side of a link. It is
// symmetric: the bridge uses it towards the console and the tests use it as
// the console. It is not safe for concurrent use; the owner serialises calls.
type reliable struct {
	out     func([]byte) // sends one datagram
	deliver func([]byte) // receives one complete network message

	nextID  int32
	queue   [][]byte
	cur     *outTransfer
	in      map[int32]*inTransfer
	recent  []int32
	lastAck []byte
	lastOut time.Time
}

func newReliable(firstID int32, out, deliver func([]byte)) *reliable {
	return &reliable{
		out:     out,
		deliver: deliver,
		nextID:  firstID,
		in:      map[int32]*inTransfer{},
		lastAck: encodeAck(ack{transferID: -1}),
	}
}

func (r *reliable) emit(b []byte, now time.Time) {
	r.out(b)
	r.lastOut = now
}

// send queues one network message (at most maxMessageSize bytes).
func (r *reliable) send(message []byte) {
	r.queue = append(r.queue, message)
}

// pending reports how many messages are not yet acknowledged.
func (r *reliable) pending() int {
	n := len(r.queue)
	if r.cur != nil {
		n++
	}
	return n
}

func (r *reliable) tick(now time.Time) {
	if r.cur == nil && len(r.queue) > 0 {
		message := r.queue[0]
		r.queue = r.queue[1:]
		t := &outTransfer{id: r.nextID}
		r.nextID++
		n := (len(message) + maxPartData - 1) / maxPartData
		for i := 0; i < n; i++ {
			end := min((i+1)*maxPartData, len(message))
			t.parts = append(t.parts, encodeDataPart(dataPart{
				transferID: t.id, numParts: n, index: i, offset: i * maxPartData, data: message[i*maxPartData : end],
			}))
		}
		t.acked = make([]bool, n)
		t.sent = make([]bool, n)
		r.cur = t
	}
	if t := r.cur; t != nil {
		if !t.lastSend.IsZero() && now.Sub(t.lastSend) >= ackTimeout {
			for i := range t.sent {
				t.sent[i] = t.acked[i]
			}
		}
		budget := partsPerTick
		for i := range t.parts {
			if budget == 0 {
				break
			}
			if !t.sent[i] {
				r.emit(t.parts[i], now)
				t.sent[i] = true
				t.lastSend = now
				budget--
			}
		}
	}
	if now.Sub(r.lastOut) >= heartbeatInterval {
		r.emit(r.lastAck, now)
	}
}

func (r *reliable) onDatagram(b []byte, now time.Time) {
	if len(b) < 2 {
		return
	}
	switch {
	case b[0] == magicAck[0] && b[1] == magicAck[1]:
		a, err := decodeAck(b)
		if err != nil || r.cur == nil || a.transferID != r.cur.id {
			return
		}
		if a.complete() {
			r.cur = nil
			return
		}
		for i := range r.cur.acked {
			if !a.isMissing(i) {
				r.cur.acked[i] = true
			}
		}
	case b[0] == game.data[0] && b[1] == game.data[1]:
		p, err := decodeDataPart(b)
		if err != nil {
			return
		}
		r.onPart(p, now)
	}
}

func (r *reliable) onPart(p dataPart, now time.Time) {
	for _, id := range r.recent {
		if id == p.transferID {
			r.sendAck(ack{transferID: p.transferID}, now)
			return
		}
	}
	t := r.in[p.transferID]
	if t == nil {
		if len(r.in) >= maxInTransfers {
			return
		}
		t = &inTransfer{numParts: p.numParts, have: make([]bool, p.numParts), buf: make([]byte, p.numParts*1024)}
		r.in[p.transferID] = t
	}
	if p.numParts != t.numParts || p.offset+len(p.data) > len(t.buf) {
		return
	}
	if !t.have[p.index] {
		t.have[p.index] = true
		t.got++
		copy(t.buf[p.offset:], p.data)
		t.size = max(t.size, p.offset+len(p.data))
	}
	a := ack{transferID: p.transferID}
	for i, ok := range t.have {
		if !ok {
			a.missing[i/64] |= 1 << (i % 64)
		}
	}
	r.sendAck(a, now)
	if t.got == t.numParts {
		delete(r.in, p.transferID)
		r.recent = append(r.recent, p.transferID)
		if len(r.recent) > rememberedIDs {
			r.recent = r.recent[1:]
		}
		r.deliver(t.buf[:t.size])
	}
}

func (r *reliable) sendAck(a ack, now time.Time) {
	r.lastAck = encodeAck(a)
	r.emit(r.lastAck, now)
}
