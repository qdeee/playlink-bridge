package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

// ownTunnel is the optional tunnel.json in the state folder: the owner's own Cloudflare tunnel,
// which gives the phone page a fixed address instead of a new random one on every start.
// It holds a secret (the tunnel token), so it lives outside the repository.
type ownTunnel struct {
	Hostname   string `json:"hostname"`    // public host name routed to the tunnel, e.g. play.example.org
	SecretPath string `json:"secret_path"` // the page is served only below /<secret_path>/
	LocalPort  int    `json:"local_port"`  // the tunnel's public host name points at http://localhost:<local_port>
	Token      string `json:"token"`       // cloudflared tunnel token
}

const tunnelFile = "tunnel.json"

var (
	hostnameRe = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)
	secretRe   = regexp.MustCompile(`^[A-Za-z0-9_-]{16,128}$`)
)

// URL is the page's public address, ending in "/".
func (t *ownTunnel) URL() string { return "https://" + t.Hostname + t.Prefix() }

// Prefix is the secret path, with a slash at both ends.
func (t *ownTunnel) Prefix() string { return "/" + t.SecretPath + "/" }

// Listen is the local address the page is served on, as the tunnel expects it.
func (t *ownTunnel) Listen() string { return fmt.Sprintf("127.0.0.1:%d", t.LocalPort) }

// loadOwnTunnel reads the tunnel config. path "" looks for tunnel.json in stateDir and returns
// nil when there is none (a quick tunnel is used then); a path that was given must exist.
func loadOwnTunnel(path, stateDir string) (*ownTunnel, string, error) {
	explicit := path != ""
	if !explicit {
		path = filepath.Join(stateDir, tunnelFile)
	}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) && !explicit {
		return nil, "", nil
	}
	if err != nil {
		return nil, path, err
	}
	if runtime.GOOS != "windows" {
		if st, err := os.Stat(path); err == nil && st.Mode().Perm()&0o077 != 0 {
			return nil, path, fmt.Errorf("it holds the tunnel token but others can read it: run  chmod 600 %q", path)
		}
	}
	var t ownTunnel
	dec := json.NewDecoder(strings.NewReader(string(b)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&t); err != nil {
		return nil, path, err
	}
	t.Hostname = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(t.Hostname), "."))
	switch {
	case !hostnameRe.MatchString(t.Hostname):
		return nil, path, fmt.Errorf("hostname %q: give only the host name, e.g. play.example.org", t.Hostname)
	case !secretRe.MatchString(t.SecretPath):
		return nil, path, errors.New("secret_path: at least 16 letters, digits, - or _ (e.g. the output of  openssl rand -hex 16)")
	case t.LocalPort < 1024 || t.LocalPort > 65535:
		return nil, path, fmt.Errorf("local_port %d: use a port from 1024 to 65535", t.LocalPort)
	case strings.TrimSpace(t.Token) == "":
		return nil, path, errors.New("token is empty")
	}
	t.Token = strings.TrimSpace(t.Token)
	return &t, path, nil
}
