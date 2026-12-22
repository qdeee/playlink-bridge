package main

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"net"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Finding the console: its system software answers a search on the local
// network (Sony's Device Discovery Protocol, which the original apps used
// too). The PS4 listens on port 987 and the PS5 on 9302.

const (
	searchFor    = 6 * time.Second        // how long to look for the first console
	searchSettle = 700 * time.Millisecond // and then for others
	searchEvery  = 500 * time.Millisecond
)

// The PS4's search first, then the PS5's.
var searches = []struct {
	port    int
	version string
}{{987, "00020020"}, {9302, "00030010"}}

type foundConsole struct {
	ip    net.IP
	kind  string // "PS4", "PS5"
	name  string // as its owner named it
	app   string // what runs on it, when it says so
	awake bool   // false: in rest mode
}

func (c foundConsole) String() string {
	s := c.ip.String() + "  " + c.kind
	if c.name != "" {
		s += "  " + c.name
	}
	if !c.awake {
		return s + "  (in rest mode)"
	}
	if c.app != "" {
		s += "  (running " + c.app + ")"
	}
	return s
}

// parseFound reads an answer: "HTTP/1.1 200 Ok" (620 in rest mode), then
// lines of "key:value".
func parseFound(ip net.IP, b []byte) (foundConsole, bool) {
	lines := strings.Split(string(b), "\n")
	first := strings.Fields(lines[0])
	if len(first) < 2 || !strings.HasPrefix(first[0], "HTTP/") {
		return foundConsole{}, false
	}
	code, err := strconv.Atoi(first[1])
	if err != nil {
		return foundConsole{}, false
	}
	c := foundConsole{ip: ip, awake: code == 200}
	for _, l := range lines[1:] {
		key, value, _ := strings.Cut(l, ":")
		value = printable(value)
		switch strings.ToLower(strings.TrimSpace(key)) {
		case "host-type":
			c.kind = value
		case "host-name":
			c.name = value
		case "running-app-name":
			c.app = value
		}
	}
	return c, c.kind != ""
}

// printable keeps what comes from the network from controlling the terminal.
func printable(s string) string {
	s = strings.TrimSpace(strings.Map(func(r rune) rune {
		if !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, s))
	if r := []rune(s); len(r) > 60 {
		s = string(r[:60])
	}
	return s
}

// searchTarget is one place to ask: from a local address to a broadcast one.
type searchTarget struct {
	from net.IP
	to   net.UDPAddr
	ask  string
}

// searchTargets asks on every network this computer is on.
func searchTargets() []searchTarget {
	var out []searchTarget
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagBroadcast == 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			n, ok := a.(*net.IPNet)
			if !ok || n.IP.To4() == nil {
				continue
			}
			to := broadcastOf(n)
			if to == nil {
				continue
			}
			for _, s := range searches {
				out = append(out, searchTarget{n.IP.To4(), net.UDPAddr{IP: to, Port: s.port}, s.version})
			}
		}
	}
	return out
}

// broadcastOf returns the broadcast address of a network, nil when it has
// none (an address by itself, as those added for more players are on macOS).
func broadcastOf(n *net.IPNet) net.IP {
	ip, mask := n.IP.To4(), n.Mask
	if len(mask) == net.IPv6len {
		mask = mask[12:]
	}
	if ones, bits := mask.Size(); ip == nil || bits != 32 || ones > 30 {
		return nil
	}
	out := make(net.IP, net.IPv4len)
	for i := range out {
		out[i] = ip[i] | ^mask[i]
	}
	return out
}

// searchConsoles asks until something answers, then a moment longer for
// others. The result is sorted by address.
func searchConsoles(targets []searchTarget, total, settle time.Duration) []foundConsole {
	answers := make(chan foundConsole, 16)
	done := make(chan struct{})
	defer close(done)
	type asker struct {
		conn *net.UDPConn
		t    searchTarget
	}
	var askers []asker
	for _, t := range targets {
		conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: t.from})
		if err != nil {
			continue
		}
		defer conn.Close()
		askers = append(askers, asker{conn, t})
		go func() {
			buf := make([]byte, 2048)
			for {
				n, from, err := conn.ReadFromUDP(buf)
				if err != nil {
					return
				}
				if c, ok := parseFound(from.IP.To4(), bytes.Clone(buf[:n])); ok {
					select {
					case answers <- c:
					case <-done:
						return
					}
				}
			}
		}()
	}
	ask := func() {
		for _, a := range askers {
			q := "SRCH * HTTP/1.1\ndevice-discovery-protocol-version:" + a.t.ask + "\n"
			a.conn.WriteToUDP([]byte(q), &a.t.to) // a network that is down is asked again
		}
	}
	found := map[string]foundConsole{}
	end := time.NewTimer(total)
	defer end.Stop()
	again := time.NewTicker(searchEvery)
	defer again.Stop()
	ask()
loop:
	for {
		select {
		case c := <-answers:
			if len(found) == 0 {
				end.Reset(settle)
			}
			found[c.ip.String()] = c
		case <-again.C:
			ask()
		case <-end.C:
			break loop
		}
	}
	out := make([]foundConsole, 0, len(found))
	for _, c := range found {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return bytes.Compare(out[i].ip, out[j].ip) < 0 })
	return out
}

// chooseConsole picks the console to use: the only one that is on, or the
// one the user names by its number. in is nil when nobody can be asked.
func chooseConsole(found []foundConsole, in io.Reader, out io.Writer) (net.IP, error) {
	var awake []foundConsole
	for _, c := range found {
		if c.awake {
			awake = append(awake, c)
		}
	}
	const byHand = "or pass its IP address (on the console: Settings, Network, connection status)"
	switch {
	case len(found) == 0:
		return nil, fmt.Errorf("no console found on this network; turn it on, check that this computer is on the same network, %s", byHand)
	case len(awake) == 0:
		return nil, fmt.Errorf("the console at %s is in rest mode; turn it on, start the game and try again", found[0].ip)
	case len(awake) == 1:
		return awake[0].ip, nil
	}
	fmt.Fprintln(out, "Consoles on this network:")
	for i, c := range awake {
		fmt.Fprintf(out, "  %d. %s\n", i+1, c)
	}
	if in == nil {
		return nil, fmt.Errorf("more than one console found; pass the IP address of the one to use")
	}
	lines := bufio.NewScanner(in)
	for {
		fmt.Fprintf(out, "Which one? 1-%d: ", len(awake))
		if !lines.Scan() {
			return nil, fmt.Errorf("no console chosen")
		}
		if n, err := strconv.Atoi(strings.TrimSpace(lines.Text())); err == nil && n >= 1 && n <= len(awake) {
			return awake[n-1].ip, nil
		}
	}
}

// moreAddresses returns the other addresses that belong to own's network on
// the same adapter: the ones added for more players.
func moreAddresses(own net.IP) []net.IP {
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		addrs, _ := i.Addrs()
		if out, ok := addressesBeside(own, addrs); ok {
			return out
		}
	}
	return nil
}

func addressesBeside(own net.IP, addrs []net.Addr) ([]net.IP, bool) {
	var network *net.IPNet // the widest one own is in: own itself may be an added address
	var all []net.IP
	has := false
	for _, a := range addrs {
		n, ok := a.(*net.IPNet)
		if !ok || n.IP.To4() == nil {
			continue
		}
		all = append(all, n.IP.To4())
		has = has || n.IP.Equal(own)
		if n.Contains(own) && (network == nil || wider(n, network)) {
			network = n
		}
	}
	if !has {
		return nil, false
	}
	var out []net.IP
	for _, ip := range all {
		if !ip.Equal(own) && network.Contains(ip) {
			out = append(out, ip)
		}
	}
	return out, true
}

func wider(a, b *net.IPNet) bool {
	x, _ := a.Mask.Size()
	y, _ := b.Mask.Size()
	return x < y
}
