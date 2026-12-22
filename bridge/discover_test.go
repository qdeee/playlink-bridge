package main

import (
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

func cidr(t *testing.T, s string) *net.IPNet {
	t.Helper()
	ip, n, err := net.ParseCIDR(s)
	if err != nil {
		t.Fatal(err)
	}
	return &net.IPNet{IP: ip, Mask: n.Mask}
}

func TestParseFound(t *testing.T) {
	ip := net.IPv4(192, 168, 1, 50).To4()
	c, ok := parseFound(ip, []byte("HTTP/1.1 200 Ok\nhost-type:PS4\nhost-name:Living\x1b[31m room\nrunning-app-name:A Game: Two\n"))
	if !ok || !c.awake || c.kind != "PS4" || c.name != "Living[31m room" || c.app != "A Game: Two" {
		t.Fatalf("got %+v %v", c, ok)
	}
	if c, ok = parseFound(ip, []byte("HTTP/1.1 620 Server Standby\r\nhost-type:PS5\r\n")); !ok || c.awake || c.kind != "PS5" {
		t.Fatalf("rest mode: got %+v %v", c, ok)
	}
	for _, bad := range []string{"", "HTTP/1.1", "HTTP/1.1 200 Ok\n", "SRCH * HTTP/1.1\nhost-type:PS4\n"} {
		if _, ok := parseFound(ip, []byte(bad)); ok {
			t.Errorf("took %q for a console", bad)
		}
	}
}

func TestBroadcastOf(t *testing.T) {
	for in, want := range map[string]string{
		"192.168.1.18/24": "192.168.1.255", "10.1.2.3/20": "10.1.15.255", "192.168.1.240/32": "<nil>", "10.0.0.1/31": "<nil>",
	} {
		if got := broadcastOf(cidr(t, in)).String(); got != want {
			t.Errorf("%s: %s, want %s", in, got, want)
		}
	}
}

// A console on the loopback answers only the second search, as after a lost packet.
func TestSearchConsoles(t *testing.T) {
	lo := net.IPv4(127, 0, 0, 1)
	console, err := net.ListenUDP("udp4", &net.UDPAddr{IP: lo})
	if err != nil {
		t.Fatal(err)
	}
	defer console.Close()
	go func() {
		buf := make([]byte, 512)
		for i := 0; ; i++ {
			n, from, err := console.ReadFromUDP(buf)
			if err != nil {
				return
			}
			if i > 0 && string(buf[:n]) == "SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00020020\n" {
				console.WriteToUDP([]byte("HTTP/1.1 200 Ok\nhost-type:PS4\n"), from)
			}
		}
	}()
	target := []searchTarget{{lo, *console.LocalAddr().(*net.UDPAddr), "00020020"}}
	got := searchConsoles(target, 5*time.Second, 50*time.Millisecond)
	if len(got) != 1 || !got[0].ip.Equal(lo) || got[0].kind != "PS4" {
		t.Fatalf("got %v", got)
	}
	if got := searchConsoles(nil, 20*time.Millisecond, 0); len(got) != 0 {
		t.Fatalf("nothing to ask, got %v", got)
	}
}

func TestChooseConsole(t *testing.T) {
	on := func(last byte) foundConsole {
		return foundConsole{ip: net.IPv4(10, 0, 0, last).To4(), kind: "PS4", awake: true}
	}
	off := foundConsole{ip: net.IPv4(10, 0, 0, 9).To4(), kind: "PS5"}
	for _, c := range []struct {
		name  string
		found []foundConsole
		in    io.Reader
		want  string // "" = an error
	}{
		{"none", nil, nil, ""},
		{"rest mode", []foundConsole{off}, nil, ""},
		{"one on", []foundConsole{on(1), off}, nil, "10.0.0.1"},
		{"two, nobody to ask", []foundConsole{on(1), on(2)}, nil, ""},
		{"two, asked", []foundConsole{on(1), on(2)}, strings.NewReader("x\n3\n2\n"), "10.0.0.2"},
		{"two, no answer", []foundConsole{on(1), on(2)}, strings.NewReader(""), ""},
	} {
		ip, err := chooseConsole(c.found, c.in, io.Discard)
		if (err != nil) != (c.want == "") || (err == nil && ip.String() != c.want) {
			t.Errorf("%s: got %v, %v", c.name, ip, err)
		}
	}
}

func TestAddressesBeside(t *testing.T) {
	own := net.IPv4(192, 168, 1, 18)
	addrs := []net.Addr{cidr(t, "fe80::1/64"), cidr(t, "192.168.1.18/24"), cidr(t, "192.168.1.240/32"), cidr(t, "192.168.1.241/24"), cidr(t, "10.0.0.5/8")}
	got, ok := addressesBeside(own, addrs)
	if !ok || joinIPs(got) != "192.168.1.240, 192.168.1.241" {
		t.Fatalf("got %v %v", got, ok)
	}
	if _, ok := addressesBeside(net.IPv4(172, 16, 0, 1), addrs); ok {
		t.Fatal("another adapter's address")
	}
}
