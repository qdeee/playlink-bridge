package server

import (
	"path/filepath"
	"testing"
)

func TestJoinKeyKeepsTheLink(t *testing.T) {
	cert := filepath.Join(t.TempDir(), "cert.pem")
	port := 0
	link := func(key string) string {
		s, err := Start(Config{LANIP: "127.0.0.1", UDPPort: port, CertPath: cert, JoinKey: key})
		if err != nil {
			t.Fatal(err)
		}
		defer s.Stop()
		port = s.port // the same one after the "restart"
		u, err := s.JoinURL("https://page.example/")
		if err != nil {
			t.Fatal(err)
		}
		return u
	}
	a, again, b := link("made-up-key-number-one"), link("made-up-key-number-one"), link("made-up-key-number-two")
	if a != again {
		t.Errorf("the link changed with the same key:\n%s\n%s", a, again)
	}
	if a == b {
		t.Error("another key gave the same link")
	}
	if link("") == link("") {
		t.Error("without a key the link has to be new each time")
	}
}

func TestJoinSecretsShape(t *testing.T) {
	u, p, tok := joinSecrets("made-up-key-number-one")
	if len(u) != 8 || len(p) != 24 || len(tok) != 16 || p[:8] == u || p[:16] == tok {
		t.Fatalf("got %q %q %q", u, p, tok)
	}
}
