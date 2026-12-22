package main

import (
	"bufio"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// recorder writes a session to a file, one JSON object per line: every
// message between the phones and the console in full, what the bridge
// reports, and the phones' own logs with the marks their players set. All
// times are this computer's. A nil recorder records nothing.
//
// The file holds player names and selfies: it is readable by its owner only
// and belongs in work/, which git ignores. scripts/session.mjs reads it.
type recorder struct {
	path string

	mu     sync.Mutex
	file   *os.File
	w      *bufio.Writer
	failed bool
}

// recordLine is one line of the file. Kind says what it is:
//
//	"up"     phone -> console       "bridge"  something the bridge reports
//	"down"   console -> phone       "log"     a line of the phone's log
//	"mark"   the player tapped the bug button
type recordLine struct {
	Time  string          `json:"time"`
	Kind  string          `json:"kind"`
	UID   string          `json:"uid,omitempty"`
	ID    *int32          `json:"id,omitempty"`   // binary: transfer id
	Type  *uint16         `json:"type,omitempty"` // binary, Frantics: message type
	JSON  json.RawMessage `json:"json,omitempty"`
	Hex   *string         `json:"hex,omitempty"` // binary: the message's bytes
	Level string          `json:"level,omitempty"`
	Msg   string          `json:"msg,omitempty"`
}

func newRecorder(dir, gameID string, now time.Time) (*recorder, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, gameID+"-"+now.Format("20060102-150405")+".jsonl")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	return &recorder{path: path, file: f, w: bufio.NewWriterSize(f, 1<<16)}, nil
}

func (r *recorder) write(at time.Time, l recordLine) {
	if r == nil {
		return
	}
	l.Time = at.Format("2006-01-02T15:04:05.000Z07:00")
	b, err := json.Marshal(l)
	r.mu.Lock()
	defer r.mu.Unlock()
	if err == nil {
		_, err = r.w.Write(append(b, '\n'))
	}
	r.check(err)
}

// check reports the first failure only; the game goes on without the file.
func (r *recorder) check(err error) {
	if err != nil && !r.failed {
		r.failed = true
		logf("recording is incomplete: %v", err)
	}
}

func (r *recorder) flush() {
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.check(r.w.Flush())
}

func (r *recorder) close() {
	if r == nil {
		return
	}
	r.flush()
	r.mu.Lock()
	defer r.mu.Unlock()
	r.check(r.file.Close())
}

// report logs a line on the terminal and keeps it in the recording.
func (r *recorder) report(uid, format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	logf("%s: %s", uid, msg)
	r.write(time.Now(), recordLine{Kind: "bridge", UID: uid, Msg: msg})
}

// text records a text frame; pings and the other envelope frames are left out.
func (r *recorder) text(kind, uid string, frame []byte) {
	if r == nil {
		return
	}
	var f struct {
		T    string          `json:"t"`
		JSON json.RawMessage `json:"json"`
	}
	if json.Unmarshal(frame, &f) != nil || f.T != "msg" || len(f.JSON) == 0 {
		return
	}
	r.write(time.Now(), recordLine{Kind: kind, UID: uid, JSON: f.JSON})
}

func (r *recorder) binary(kind, uid string, id int32, data []byte) {
	if r == nil {
		return
	}
	l := recordLine{Kind: kind, UID: uid, ID: &id}
	if game == gameFrantics && len(data) >= 4 { // u16 length, u16 type, payload
		t := binary.LittleEndian.Uint16(data[2:])
		l.Type = &t
		data = data[4:]
	}
	h := hex.EncodeToString(data)
	l.Hex = &h
	r.write(time.Now(), l)
}

// phoneLog takes a frame of the page's log, {"t":"log","now":ms,"entries":
// [{"t":ms,"level":"info","msg":"..."}]}, and reports whether it was one.
// The phone's clock is off by some amount; "now" is the phone's time as it
// sent the frame, so the difference puts its lines on this computer's clock.
func (r *recorder) phoneLog(uid string, frame []byte) bool {
	var f struct {
		T       string `json:"t"`
		Now     int64  `json:"now"`
		Entries []struct {
			T     int64  `json:"t"`
			Level string `json:"level"`
			Msg   string `json:"msg"`
		} `json:"entries"`
	}
	if json.Unmarshal(frame, &f) != nil || f.T != "log" {
		return false
	}
	if r == nil {
		return true
	}
	received := time.Now()
	for _, e := range f.Entries {
		at := received.Add(-time.Duration(f.Now-e.T) * time.Millisecond)
		if e.Level == "mark" {
			logf("%s: MARK %s", uid, e.Msg)
			r.write(at, recordLine{Kind: "mark", UID: uid, Msg: e.Msg})
			continue
		}
		r.write(at, recordLine{Kind: "log", UID: uid, Level: e.Level, Msg: e.Msg})
	}
	return true
}
