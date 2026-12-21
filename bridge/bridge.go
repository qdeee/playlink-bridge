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
	headerKeep     = 15 * time.Second
	maxTextFrame   = 65536
	contentHeader  = "ClientImageResourceContentTransferMessage"
	refuseGameFull = 2
)

type bridgeConfig struct {
	consoleIP   net.IP
	playerIPs   []net.IP // one local address per player; the first is this computer's own
	consolePort int      // tests only
	listenPort  int      // tests only
	verbose     bool
}

type heldHeader struct {
	json []byte
	at   time.Time
}

// player links one phone page (a data channel session) to one console session.
type player struct {
	page    int32
	uid     string
	ip      net.IP
	console *consoleSession
	joined  bool
	pending bool
	since   time.Time
	headers map[int32]heldHeader // content headers waiting for their bytes
}

// bridge translates between phone pages (WebRTC data channels with the
// thats-you-desktop envelope) and a real console (the original UDP protocol).
type bridge struct {
	cfg     bridgeConfig
	srv     *server.Server
	events  chan sessionEvent
	byPage  map[int32]*player
	bySess  map[*consoleSession]*player
	ipOfUID map[string]string
	ipInUse map[string]*player
}

func newBridge(cfg bridgeConfig, srv *server.Server) *bridge {
	return &bridge{
		cfg:     cfg,
		srv:     srv,
		events:  make(chan sessionEvent, 256),
		byPage:  map[int32]*player{},
		bySess:  map[*consoleSession]*player{},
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
			b.onPageText(p, ev.Data)
		} else {
			b.onHello(ev.Session, ev.Data)
		}
	case server.EventBinary:
		if p := b.byPage[ev.Session]; p != nil {
			b.onPageContent(p, ev.TransferID, ev.Data)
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
	cs, err := startConsoleSession(sessionConfig{
		uid: uid, localIP: ip, consoleIP: b.cfg.consoleIP,
		consolePort: b.cfg.consolePort, listenPort: b.cfg.listenPort, events: b.events,
	})
	if err != nil {
		logf("%s: %v", uid, err)
		b.srv.Close(page)
		return
	}
	p := &player{page: page, uid: uid, ip: ip, console: cs, since: time.Now(), headers: map[int32]heldHeader{}}
	b.byPage[page] = p
	b.bySess[cs] = p
	b.ipOfUID[uid] = ip.String()
	b.ipInUse[ip.String()] = p
	logf("%s: phone connected, joining the console from %s", uid, ip)
}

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

func (b *bridge) onPageText(p *player, frame []byte) {
	var f struct {
		T    string          `json:"t"`
		JSON json.RawMessage `json:"json"`
	}
	if err := json.Unmarshal(frame, &f); err != nil || f.T != "msg" || len(f.JSON) == 0 {
		return // pings and anything unknown
	}
	var head struct {
		TypeString string
		TransferID *int32
	}
	json.Unmarshal(f.JSON, &head)
	if b.cfg.verbose {
		logf("%s -> console: %s", p.uid, head.TypeString)
	}
	if head.TypeString == contentHeader && head.TransferID != nil {
		// The app sends a content header and its bytes as one batch; wait for the bytes.
		p.headers[*head.TransferID] = heldHeader{json: f.JSON, at: time.Now()}
		return
	}
	b.toConsole(p, encodeMessage(jsonTransferID, f.JSON))
}

func (b *bridge) onPageContent(p *player, transferID int32, data []byte) {
	if b.cfg.verbose {
		logf("%s -> console: content %d (%d bytes)", p.uid, transferID, len(data))
	}
	if h, ok := p.headers[transferID]; ok {
		delete(p.headers, transferID)
		b.toConsole(p, encodeBatch(transferID+1, []segment{{jsonTransferID, h.json}, {transferID, data}}))
		return
	}
	b.toConsole(p, encodeMessage(transferID, data))
}

func (b *bridge) toConsole(p *player, message []byte) {
	if err := p.console.sendMessage(message); err != nil {
		logf("%s: %v", p.uid, err)
	}
}

// --- console -> phone page ---------------------------------------------------

func (b *bridge) onConsoleEvent(ev sessionEvent) {
	p := b.bySess[ev.session]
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
	case evSegment:
		b.toPage(p, ev.seg)
	}
}

func (b *bridge) toPage(p *player, seg segment) {
	if seg.id != jsonTransferID {
		if b.cfg.verbose {
			logf("console -> %s: content %d (%d bytes)", p.uid, seg.id, len(seg.data))
		}
		if seg.id <= 0 || len(seg.data) == 0 {
			return
		}
		if err := b.srv.SendBinary(p.page, seg.id, seg.data); err != nil {
			logf("%s: content %d not delivered: %v", p.uid, seg.id, err)
		}
		return
	}
	if !json.Valid(seg.data) {
		logf("%s: dropped a non-JSON message from the console", p.uid)
		return
	}
	if b.cfg.verbose {
		var head struct{ TypeString string }
		json.Unmarshal(seg.data, &head)
		logf("console -> %s: %s", p.uid, head.TypeString)
	}
	frame := make([]byte, 0, len(seg.data)+32)
	frame = append(frame, `{"t":"msg","id":-7503,"json":`...)
	frame = append(frame, seg.data...)
	frame = append(frame, '}')
	if len(frame) > maxTextFrame {
		logf("%s: dropped a %d byte message, too large for the page", p.uid, len(frame))
		return
	}
	if err := b.srv.SendText(p.page, frame); err != nil {
		logf("%s: message not delivered: %v", p.uid, err)
	}
}

func (b *bridge) housekeeping(now time.Time) {
	for _, p := range b.byPage {
		if !p.joined && !p.pending && now.Sub(p.since) > pendingAfter {
			p.pending = true
			b.srv.SendText(p.page, []byte(`{"t":"pending"}`))
		}
		for id, h := range p.headers {
			if now.Sub(h.at) > headerKeep {
				delete(p.headers, id)
				logf("%s: content %d never arrived from the phone", p.uid, id)
			}
		}
	}
}
