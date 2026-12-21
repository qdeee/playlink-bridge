package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"time"

	"playlink-bridge/pagelink/server"
)

const (
	pendingAfter   = 3 * time.Second
	maxTextFrame   = 65536
	refuseGameFull = 2
)

type bridgeConfig struct {
	consoleIP   net.IP
	playerIPs   []net.IP // one local address per player; the first is this computer's own
	consolePort int      // tests only
	listenPort  int      // tests only
	verbose     bool
}

// player links one phone page (a data channel session) to one console link.
type player struct {
	page    int32
	uid     string
	ip      net.IP
	console consoleLink
	joined  bool
	pending bool
	since   time.Time
}

// bridge carries messages between phone pages (WebRTC data channels) and a
// real console, in the protocol of the game being served (games.go).
type bridge struct {
	cfg     bridgeConfig
	srv     *server.Server
	events  chan linkEvent
	byPage  map[int32]*player
	bySess  map[consoleLink]*player
	ipOfUID map[string]string
	ipInUse map[string]*player
}

func newBridge(cfg bridgeConfig, srv *server.Server) *bridge {
	return &bridge{
		cfg:     cfg,
		srv:     srv,
		events:  make(chan linkEvent, 256),
		byPage:  map[int32]*player{},
		bySess:  map[consoleLink]*player{},
		ipOfUID: map[string]string{},
		ipInUse: map[string]*player{},
	}
}

func (b *bridge) run(ctx context.Context) {
	pageEvents := make(chan server.Event)
	go func() {
		defer close(pageEvents)
		for {
			ev, err := b.srv.Next(ctx)
			if err != nil {
				return
			}
			select {
			case pageEvents <- ev:
			case <-ctx.Done():
				return
			}
		}
	}()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	defer func() {
		for _, p := range b.byPage {
			go p.console.close()
		}
	}()
	for {
		select {
		case <-ctx.Done():
			return
		case ev, ok := <-pageEvents:
			if !ok {
				return
			}
			b.onPageEvent(ev)
		case ev := <-b.events:
			b.onConsoleEvent(ev)
		case now := <-tick.C:
			b.housekeeping(now)
		}
	}
}

// --- phone page -> console ---------------------------------------------------

func (b *bridge) onPageEvent(ev server.Event) {
	switch ev.Kind {
	case server.EventText:
		if p := b.byPage[ev.Session]; p != nil {
			p.console.fromPageText(ev.Data)
		} else {
			b.onHello(ev.Session, ev.Data)
		}
	case server.EventBinary:
		if p := b.byPage[ev.Session]; p != nil {
			p.console.fromPageBinary(ev.TransferID, ev.Data)
		}
	case server.EventClosed:
		if p := b.byPage[ev.Session]; p != nil {
			logf("%s: phone disconnected", p.uid)
			b.drop(p)
		}
	case server.EventLog:
		if b.cfg.verbose {
			logf("webrtc: %s", ev.Data)
		}
	}
}

func (b *bridge) onHello(page int32, frame []byte) {
	var hello struct {
		UID string `json:"uid"`
	}
	if err := json.Unmarshal(frame, &hello); err != nil || hello.UID == "" {
		b.srv.Close(page)
		return
	}
	uid := hello.UID
	// A reload arrives as a new session with the same UID: replace the old one.
	for _, old := range b.byPage {
		if old.uid == uid {
			b.srv.Close(old.page)
			b.drop(old)
		}
	}
	ip := b.pickIP(uid)
	if ip == nil {
		logf("%s: refused, all %d player addresses are in use", uid, len(b.cfg.playerIPs))
		b.srv.SendText(page, []byte(fmt.Sprintf(`{"t":"refused","reason":%d}`, refuseGameFull)))
		b.srv.Close(page)
		return
	}
	cs, err := game.startLink(linkConfig{
		uid: uid, localIP: ip, consoleIP: b.cfg.consoleIP, consolePort: b.cfg.consolePort,
		listenPort: b.cfg.listenPort, verbose: b.cfg.verbose, events: b.events,
	})
	if err != nil {
		logf("%s: %v", uid, err)
		b.srv.Close(page)
		return
	}
	p := &player{page: page, uid: uid, ip: ip, console: cs, since: time.Now()}
	b.byPage[page] = p
	b.bySess[cs] = p
	b.ipOfUID[uid] = ip.String()
	b.ipInUse[ip.String()] = p
	logf("%s: phone connected, joining the console from %s", uid, ip)
}

func (b *bridge) pickIP(uid string) net.IP {
	if !game.onePlayerPerIP {
		return b.cfg.playerIPs[0]
	}
	if prev, ok := b.ipOfUID[uid]; ok && b.ipInUse[prev] == nil {
		for _, ip := range b.cfg.playerIPs {
			if ip.String() == prev {
				return ip
			}
		}
	}
	// Prefer an address no other phone has used, so a returning phone finds its own free.
	var fallback net.IP
	for _, ip := range b.cfg.playerIPs {
		if b.ipInUse[ip.String()] != nil {
			continue
		}
		remembered := false
		for _, used := range b.ipOfUID {
			if used == ip.String() {
				remembered = true
			}
		}
		if !remembered {
			return ip
		}
		if fallback == nil {
			fallback = ip
		}
	}
	return fallback
}

func (b *bridge) drop(p *player) {
	delete(b.byPage, p.page)
	delete(b.bySess, p.console)
	if b.ipInUse[p.ip.String()] == p {
		delete(b.ipInUse, p.ip.String())
	}
	p.console.close()
}

// --- console -> phone page ---------------------------------------------------

func (b *bridge) onConsoleEvent(ev linkEvent) {
	p := b.bySess[ev.link]
	if p == nil {
		return
	}
	switch ev.kind {
	case evJoined:
		p.joined = true
		logf("%s: joined the game", p.uid)
		b.srv.SendText(p.page, []byte(`{"t":"joined"}`))
	case evRefused:
		logf("%s: the console refused the player (reason %d)", p.uid, ev.reason)
		b.srv.SendText(p.page, []byte(fmt.Sprintf(`{"t":"refused","reason":%d}`, ev.reason)))
		b.srv.Close(p.page)
		b.drop(p)
	case evDead:
		logf("%s: %s", p.uid, ev.detail)
		b.srv.Close(p.page)
		b.drop(p)
	case evMessage:
		for _, f := range p.console.toPage(ev) {
			b.send(p, f)
		}
	}
}

func (b *bridge) send(p *player, f pageFrame) {
	if f.text == nil {
		if err := b.srv.SendBinary(p.page, f.transferID, f.binary); err != nil {
			logf("%s: binary %d not delivered: %v", p.uid, f.transferID, err)
		}
		return
	}
	if len(f.text) > maxTextFrame {
		logf("%s: dropped a %d byte message, too large for the page", p.uid, len(f.text))
		return
	}
	if err := b.srv.SendText(p.page, f.text); err != nil {
		logf("%s: message not delivered: %v", p.uid, err)
	}
}

func (b *bridge) housekeeping(now time.Time) {
	for _, p := range b.byPage {
		if !p.joined && !p.pending && now.Sub(p.since) > pendingAfter {
			p.pending = true
			b.srv.SendText(p.page, []byte(`{"t":"pending"}`))
		}
		p.console.housekeeping(now)
	}
}
