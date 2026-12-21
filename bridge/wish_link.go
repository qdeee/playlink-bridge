package main

import (
	"encoding/json"
	"time"
)

const (
	headerKeep    = 15 * time.Second
	contentHeader = "ClientImageResourceContentTransferMessage"
)

type heldHeader struct {
	json []byte
	at   time.Time
}

// wishLink joins a Wish Studios game (That's You!, Knowledge is Power). The
// page speaks the games' own JSON messages, wrapped in the envelope of the
// thats-you-desktop page, and sends picture bytes as binary transfers.
type wishLink struct {
	uid     string
	verbose bool
	session *consoleSession
	headers map[int32]heldHeader // content headers waiting for their bytes
}

func startWishLink(cfg linkConfig) (consoleLink, error) {
	l := &wishLink{uid: cfg.uid, verbose: cfg.verbose, headers: map[int32]heldHeader{}}
	s, err := startConsoleSession(cfg, l)
	if err != nil {
		return nil, err
	}
	l.session = s
	return l, nil
}

func (l *wishLink) close() { l.session.close() }

func (l *wishLink) fromPageText(frame []byte) {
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
	if l.verbose {
		logf("%s -> console: %s", l.uid, head.TypeString)
	}
	if head.TypeString == contentHeader && head.TransferID != nil {
		// The app sends a content header and its bytes as one batch; wait for the bytes.
		l.headers[*head.TransferID] = heldHeader{json: f.JSON, at: time.Now()}
		return
	}
	l.toConsole(encodeMessage(jsonTransferID, f.JSON))
}

func (l *wishLink) fromPageBinary(transferID int32, data []byte) {
	if l.verbose {
		logf("%s -> console: content %d (%d bytes)", l.uid, transferID, len(data))
	}
	if h, ok := l.headers[transferID]; ok {
		delete(l.headers, transferID)
		l.toConsole(encodeBatch(transferID+1, []segment{{jsonTransferID, h.json}, {transferID, data}}))
		return
	}
	l.toConsole(encodeMessage(transferID, data))
}

func (l *wishLink) toConsole(message []byte) {
	if err := l.session.sendMessage(message); err != nil {
		logf("%s: %v", l.uid, err)
	}
}

func (l *wishLink) toPage(ev linkEvent) []pageFrame {
	seg := ev.data.(segment)
	if seg.id != jsonTransferID {
		if l.verbose {
			logf("console -> %s: content %d (%d bytes)", l.uid, seg.id, len(seg.data))
		}
		if seg.id <= 0 || len(seg.data) == 0 {
			return nil
		}
		return []pageFrame{{transferID: seg.id, binary: seg.data}}
	}
	if !json.Valid(seg.data) {
		logf("%s: dropped a non-JSON message from the console", l.uid)
		return nil
	}
	if l.verbose {
		var head struct{ TypeString string }
		json.Unmarshal(seg.data, &head)
		logf("console -> %s: %s", l.uid, head.TypeString)
	}
	frame := make([]byte, 0, len(seg.data)+32)
	frame = append(frame, `{"t":"msg","id":-7503,"json":`...)
	frame = append(frame, seg.data...)
	frame = append(frame, '}')
	return []pageFrame{{text: frame}}
}

func (l *wishLink) housekeeping(now time.Time) {
	for id, h := range l.headers {
		if now.Sub(h.at) > headerKeep {
			delete(l.headers, id)
			logf("%s: content %d never arrived from the phone", l.uid, id)
		}
	}
}
