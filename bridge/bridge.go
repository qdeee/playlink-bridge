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
	pendingAfter = 3 * time.Second
	maxTextFrame = 65536
	// refuseNoAddress is the bridge's own reason, apart from the console's
	// small numbers: no local address is left for one more player.
	refuseNoAddress = 1000
)

type bridgeConfig struct {
	consoleIP   net.IP
	playerIPs   []net.IP // one local address per player; the first is this computer's own
	consolePort int      // tests only
	listenPort  int      // tests only
	verbose     bool
	record      *recorder // nil: not recording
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
			if b.cfg.record.phoneLog(p.uid, ev.Data) {
				return
			}
			b.cfg.record.text("up", p.uid, ev.Data)
			p.console.fromPageText(ev.Data)
		} else {
			b.onHello(ev.Session, ev.Data)
		}
	case server.EventBinary:
		if p := b.byPage[ev.Session]; p != nil {
			b.cfg.record.binary("up", p.uid, ev.TransferID, ev.Data)
			p.console.fromPageBinary(ev.TransferID, ev.Data)
		}
	case server.EventClosed:
		if p := b.byPage[ev.Session]; p != nil {
			b.cfg.record.report(p.uid, "phone disconnected")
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
		b.cfg.record.report(uid, "refused, all %d player addresses are in use; add one with scripts/add-player-ips and restart the bridge", len(b.cfg.playerIPs))
		b.srv.SendText(page, []byte(fmt.Sprintf(`{"t":"refused","reason":%d}`, refuseNoAddress)))
		b.srv.Close(page)
		return
	}
	cs, err := game.startLink(linkConfig{
		uid: uid, localIP: ip, consoleIP: b.cfg.consoleIP, consolePort: b.cfg.consolePort,
		listenPort: b.cfg.listenPort, verbose: b.cfg.verbose, events: b.events,
	})
	if err != nil {
		b.cfg.record.report(uid, "%v", err)
		b.srv.Close(page)
		return
	}
	p := &player{page: page, uid: uid, ip: ip, console: cs, since: time.Now()}
	b.byPage[page] = p
	b.bySess[cs] = p
	b.ipOfUID[uid] = ip.String()
	b.ipInUse[ip.String()] = p
	b.cfg.record.report(uid, "phone connected, joining the console from %s", ip)
}

// pickIP gives each phone a local address of its own while there are free ones.
// After that a game that allows it shares the first; for the others it returns nil.
func (b *bridge) pickIP(uid string) net.IP {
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
	if fallback == nil && !game.onePlayerPerIP {
		return b.cfg.playerIPs[0]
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
		b.cfg.record.report(p.uid, "joined the game")
		b.srv.SendText(p.page, []byte(`{"t":"joined"}`))
	case evRefused:
		b.cfg.record.report(p.uid, "the console refused the player (reason %d)", ev.reason)
		b.srv.SendText(p.page, []byte(fmt.Sprintf(`{"t":"refused","reason":%d}`, ev.reason)))
		b.srv.Close(p.page)
		b.drop(p)
	case evDead:
		b.cfg.record.report(p.uid, "%s", ev.detail)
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
		b.cfg.record.binary("down", p.uid, f.transferID, f.binary)
		if err := b.srv.SendBinary(p.page, f.transferID, f.binary); err != nil {
			b.cfg.record.report(p.uid, "binary %d not delivered: %v", f.transferID, err)
		}
		return
	}
	b.cfg.record.text("down", p.uid, f.text)
	if len(f.text) > maxTextFrame {
		b.cfg.record.report(p.uid, "dropped a %d byte message, too large for the page", len(f.text))
		return
	}
	if err := b.srv.SendText(p.page, f.text); err != nil {
		b.cfg.record.report(p.uid, "message not delivered: %v", err)
	}
}

func (b *bridge) housekeeping(now time.Time) {
	b.cfg.record.flush()
	for _, p := range b.byPage {
		if !p.joined && !p.pending && now.Sub(p.since) > pendingAfter {
			p.pending = true
			b.srv.SendText(p.page, []byte(`{"t":"pending"}`))
		}
		p.console.housekeeping(now)
	}
}
