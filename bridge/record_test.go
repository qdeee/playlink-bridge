package main

import (
	"bufio"
	"encoding/hex"
	"encoding/json"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"
)

func readRecording(t *testing.T, r *recorder) []recordLine {
	t.Helper()
	r.close()
	f, err := os.Open(r.path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var out []recordLine
	s := bufio.NewScanner(f)
	for s.Scan() {
		var l recordLine
		if err := json.Unmarshal(s.Bytes(), &l); err != nil {
			t.Fatalf("%v in %s", err, s.Text())
		}
		out = append(out, l)
	}
	return out
}

func TestRecorderKeepsMessagesInFull(t *testing.T) {
	withGame(t, gameFrantics)
	r, err := newRecorder(t.TempDir(), "frantics", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if st, _ := os.Stat(r.path); runtime.GOOS != "windows" && st.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", st.Mode())
	}
	payload := strings.Repeat("ab", 5000)
	raw, _ := hex.DecodeString("8813" + "b004" + payload) // 5000 bytes of type 1200
	r.binary("up", "p", 2, raw)
	r.text("down", "p", []byte(`{"t":"msg","id":-7503,"json":{"TypeString":"X"}}`))
	r.text("up", "p", []byte(`{"t":"ping"}`))
	r.text("up", "p", []byte(`{"t":"hello","token":"secret","uid":"p"}`))
	got := readRecording(t, r)
	if len(got) != 2 {
		t.Fatalf("%d lines", len(got))
	}
	if got[0].Kind != "up" || *got[0].ID != 2 || *got[0].Type != 1200 || *got[0].Hex != payload {
		t.Fatalf("binary line %+v", got[0])
	}
	if string(got[1].JSON) != `{"TypeString":"X"}` {
		t.Fatalf("text line %s", got[1].JSON)
	}
}

func TestRecorderPutsPhoneLogOnOurClock(t *testing.T) {
	r, err := newRecorder(t.TempDir(), "kip", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	// a phone whose clock is far off; the mark was set 2 s before sending
	frame := []byte(`{"t":"log","now":5000,"entries":[{"t":3000,"level":"mark","msg":"#1"},{"t":5000,"level":"info","msg":"hi"}]}`)
	if !r.phoneLog("p", frame) || r.phoneLog("p", []byte(`{"t":"ping"}`)) {
		t.Fatal("log frames are not told apart")
	}
	got := readRecording(t, r)
	if len(got) != 2 || got[0].Kind != "mark" || got[1].Kind != "log" || got[1].Level != "info" {
		t.Fatalf("%+v", got)
	}
	a, _ := time.Parse(time.RFC3339, got[0].Time)
	b, _ := time.Parse(time.RFC3339, got[1].Time)
	if d := b.Sub(a); d < 1990*time.Millisecond || d > 2010*time.Millisecond || time.Since(b) > time.Minute {
		t.Fatalf("times %s and %s", got[0].Time, got[1].Time)
	}
}

func TestNoRecorderIsHarmless(t *testing.T) {
	var r *recorder
	r.binary("up", "p", 1, nil)
	r.text("up", "p", nil)
	r.report("p", "fine")
	if !r.phoneLog("p", []byte(`{"t":"log"}`)) {
		t.Fatal("a log frame must not reach the console")
	}
	r.flush()
	r.close()
}
