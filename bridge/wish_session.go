package main

import (
	"bytes"
	"fmt"
	"math/rand"
	"net"
	"sync"
	"time"
)

const (
	joinRetry    = 1500 * time.Millisecond
	deathTime    = 17 * time.Second
	sessionTick  = 20 * time.Millisecond
	readBufBytes = 2048
)

// consoleSession is one player's UDP link to a console running a Wish
// Studios game. The console tells players apart by source IP only, so every
// session binds its own local IP.
type consoleSession struct {
	uid     string
	localIP net.IP
	console *net.UDPAddr
	events  chan<- linkEvent
	owner   consoleLink // what the bridge knows this session as

	recv *net.UDPConn // console -> us, bound to localIP:9060
	send *net.UDPConn // us -> console, bound to localIP:ephemeral

	mu        sync.Mutex
	rel       *reliable
	inbox     []linkEvent
	joined    bool
	nonce     byte
	lastJoin  time.Time
	lastHeard time.Time
	started   time.Time

	stop     chan struct{}
	stopOnce sync.Once
	wg       sync.WaitGroup
}

func startConsoleSession(cfg linkConfig, owner consoleLink) (*consoleSession, error) {
	if cfg.consolePort == 0 {
		cfg.consolePort = consolePort
	}
	if cfg.listenPort == 0 {
		cfg.listenPort = phonePort
	}
	recv, err := net.ListenUDP("udp4", &net.UDPAddr{IP: cfg.localIP, Port: cfg.listenPort})
	if err != nil {
		return nil, fmt.Errorf("cannot listen on %s:%d: %w", cfg.localIP, cfg.listenPort, err)
	}
	send, err := net.ListenUDP("udp4", &net.UDPAddr{IP: cfg.localIP})
	if err != nil {
		recv.Close()
		return nil, fmt.Errorf("cannot open a socket on %s: %w", cfg.localIP, err)
	}
	now := time.Now()
	s := &consoleSession{
		uid:     cfg.uid,
		localIP: cfg.localIP,
		console: &net.UDPAddr{IP: cfg.consoleIP, Port: cfg.consolePort},
		events:  cfg.events,
		owner:   owner,
		recv:    recv,
		send:    send,
		nonce:   byte(rand.Intn(127)),
		started: now,
		stop:    make(chan struct{}),
	}
	// The console remembers the last transfer IDs of a peer for a while, so a
	// player who rejoins from the same address must not start from 1 again.
	firstID := int32(1000 + (now.Unix()%1_000_000)*1000)
	s.rel = newReliable(firstID, s.write, s.onMessage)
	s.wg.Add(3)
	go s.readLoop(recv)
	go s.readLoop(send)
	go s.tickLoop()
	return s, nil
}

func (s *consoleSession) write(b []byte) {
	s.send.WriteToUDP(b, s.console)
}

func (s *consoleSession) emit(ev linkEvent) {
	ev.link = s.owner
	select {
	case s.events <- ev:
	case <-s.stop:
	}
}

// sendMessage queues one network message for the console.
func (s *consoleSession) sendMessage(message []byte) error {
	if len(message) > maxMessageSize {
		return fmt.Errorf("message of %d bytes is over the console's limit of %d", len(message), maxMessageSize)
	}
	s.mu.Lock()
	s.rel.send(message)
	s.mu.Unlock()
	return nil
}

func (s *consoleSession) close() {
	s.stopOnce.Do(func() {
		close(s.stop)
		s.recv.Close()
		s.send.Close()
	})
	s.wg.Wait()
}

func (s *consoleSession) readLoop(conn *net.UDPConn) {
	defer s.wg.Done()
	buf := make([]byte, readBufBytes)
	for {
		n, from, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		if !from.IP.Equal(s.console.IP) {
			continue
		}
		s.onDatagram(append([]byte(nil), buf[:n]...))
	}
}

func (s *consoleSession) onDatagram(b []byte) {
	now := time.Now()
	s.mu.Lock()
	s.lastHeard = now
	if !s.joined {
		switch {
		case len(b) >= 8 && bytes.HasPrefix(b, game.joinResponse) && b[7] == s.nonce:
			s.joined = true
			s.mu.Unlock()
			s.emit(linkEvent{kind: evJoined})
		case len(b) >= 8 && game.joinRefuse != nil && bytes.HasPrefix(b, game.joinRefuse):
			s.mu.Unlock()
			s.emit(linkEvent{kind: evRefused, reason: int(b[7])})
		default:
			s.mu.Unlock()
		}
		return
	}
	// onMessage runs under the lock and only fills the inbox; the events are
	// emitted after unlocking so a slow consumer never blocks the link.
	s.rel.onDatagram(b, now)
	inbox := s.inbox
	s.inbox = nil
	s.mu.Unlock()
	for _, ev := range inbox {
		s.emit(ev)
	}
}

func (s *consoleSession) onMessage(message []byte) {
	segs, err := decodeMessage(message)
	if err != nil {
		logf("%s: dropped a message from the console: %v", s.uid, err)
		return
	}
	for _, seg := range segs {
		seg.data = append([]byte(nil), seg.data...)
		s.inbox = append(s.inbox, linkEvent{kind: evMessage, data: seg})
	}
}

func (s *consoleSession) tickLoop() {
	defer s.wg.Done()
	t := time.NewTicker(sessionTick)
	defer t.Stop()
	for {
		select {
		case <-s.stop:
			return
		case now := <-t.C:
			s.mu.Lock()
			var dead string
			if s.joined {
				s.rel.tick(now)
				if now.Sub(s.lastHeard) > deathTime {
					dead = "the console stopped answering"
				}
			} else {
				if now.Sub(s.lastJoin) >= joinRetry {
					s.write(encodeJoinRequest(s.nonce, s.uid))
					s.lastJoin = now
				}
				if now.Sub(s.started) > deathTime+3*time.Second {
					dead = "no game answered"
				}
			}
			s.mu.Unlock()
			if dead != "" {
				s.emit(linkEvent{kind: evDead, detail: dead})
				return
			}
		}
	}
}
