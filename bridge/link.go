package main

import (
	"net"
	"time"
)

// consoleLink is one player's connection to the console, in whichever
// protocol the game speaks (see games.go). The bridge calls its methods from
// its own loop only; the link reports back through linkEvents.
type consoleLink interface {
	// fromPageText and fromPageBinary take a frame the phone page sent.
	fromPageText(frame []byte)
	fromPageBinary(transferID int32, data []byte)
	// toPage turns a message from the console into frames for the page.
	toPage(ev linkEvent) []pageFrame
	// housekeeping runs about once a second.
	housekeeping(now time.Time)
	close()
}

type linkEventKind int

const (
	evJoined linkEventKind = iota
	evRefused
	evMessage
	evDead
)

// linkEvent is something a console link reports to the bridge.
type linkEvent struct {
	link   consoleLink
	kind   linkEventKind
	reason int    // evRefused
	data   any    // evMessage: protocol-specific, read back by the link's toPage
	detail string // evDead
}

// pageFrame is one frame for the phone page: text, or binary with a transfer id.
type pageFrame struct {
	text       []byte
	transferID int32
	binary     []byte
}

// linkConfig is what every protocol needs to join the console for one phone.
type linkConfig struct {
	uid         string
	localIP     net.IP
	consoleIP   net.IP
	consolePort int // tests only; 0 = the game's port
	listenPort  int // tests only
	verbose     bool
	events      chan<- linkEvent
}
