package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func writeTunnel(t *testing.T, dir, body string, mode os.FileMode) string {
	t.Helper()
	p := filepath.Join(dir, tunnelFile)
	if err := os.WriteFile(p, []byte(body), mode); err != nil {
		t.Fatal(err)
	}
	os.Chmod(p, mode)
	return p
}

const goodTunnel = `{"hostname":"Play.Example.org.","secret_path":"0123456789abcdef","local_port":47080,"token":" tok "}`

func TestOwnTunnelAbsentMeansQuick(t *testing.T) {
	tun, _, err := loadOwnTunnel("", t.TempDir())
	if tun != nil || err != nil {
		t.Errorf("got %v, %v; want nil, nil", tun, err)
	}
}

func TestOwnTunnelGivenPathMustExist(t *testing.T) {
	if _, _, err := loadOwnTunnel(filepath.Join(t.TempDir(), "nope.json"), t.TempDir()); err == nil {
		t.Error("want error")
	}
}

func TestOwnTunnelLoads(t *testing.T) {
	dir := t.TempDir()
	writeTunnel(t, dir, goodTunnel, 0o600)
	tun, _, err := loadOwnTunnel("", dir)
	if err != nil {
		t.Fatal(err)
	}
	if tun.URL() != "https://play.example.org/0123456789abcdef/" || tun.Listen() != "127.0.0.1:47080" ||
		tun.Prefix() != "/0123456789abcdef/" || tun.Token != "tok" {
		t.Errorf("got %+v, url %s", tun, tun.URL())
	}
}

func TestOwnTunnelRefusesReadableByOthers(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no unix permissions")
	}
	dir := t.TempDir()
	writeTunnel(t, dir, goodTunnel, 0o644)
	if _, _, err := loadOwnTunnel("", dir); err == nil || !strings.Contains(err.Error(), "chmod 600") {
		t.Errorf("err %v", err)
	}
}

func TestOwnTunnelRejectsBadValues(t *testing.T) {
	for name, body := range map[string]string{
		"url as host":  `{"hostname":"https://play.example.org/","secret_path":"0123456789abcdef","local_port":47080,"token":"t"}`,
		"short secret": `{"hostname":"play.example.org","secret_path":"abc","local_port":47080,"token":"t"}`,
		"slash secret": `{"hostname":"play.example.org","secret_path":"0123456789abcdef/x","local_port":47080,"token":"t"}`,
		"low port":     `{"hostname":"play.example.org","secret_path":"0123456789abcdef","local_port":80,"token":"t"}`,
		"no token":     `{"hostname":"play.example.org","secret_path":"0123456789abcdef","local_port":47080,"token":" "}`,
		"typo field":   `{"hostname":"play.example.org","secret":"0123456789abcdef","local_port":47080,"token":"t"}`,
	} {
		dir := t.TempDir()
		writeTunnel(t, dir, body, 0o600)
		if _, _, err := loadOwnTunnel("", dir); err == nil {
			t.Errorf("%s: want error", name)
		}
	}
}
