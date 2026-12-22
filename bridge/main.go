// playlink-bridge lets phone browsers play the PS4 PlayLink games That's You!
// and Knowledge is Power on a real console.
//
// Phones open the web controller in web/; this program forwards every message
// between the page and the console over the original companion-app protocol.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"playlink-bridge/pagelink/pagehost"
	"playlink-bridge/pagelink/server"
)

var langRe = regexp.MustCompile(`^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,4})?$`)

// langParam is the part of the page's link that sets its language.
func langParam(lang string) string {
	if lang == "" {
		return ""
	}
	return "&lang=" + lang
}

func logf(format string, args ...any) { log.Printf(format, args...) }

func main() {
	var (
		consoleFlag = flag.String("console", "", "IP address of the console (default: found on the local network)")
		gameFlag    = flag.String("game", "", "which game runs on the PS4 (required): "+gameIDs())
		pageDir     = flag.String("page", "", "folder with the built phone page (work/web-dist)")
		pageURL     = flag.String("page-url", "", "public https address where the page is already hosted (skips the tunnel)")
		extraIPs    = flag.String("player-ips", "", "comma-separated extra local addresses, one per additional player (default: every address added to the adapter)")
		udpPort     = flag.Int("webrtc-port", 47000, "UDP port the phones connect to")
		stateDir    = flag.String("state", defaultStateDir(), "folder for the certificate and tunnel pid file")
		cloudflared = flag.String("cloudflared", "", "path of cloudflared (default: found on PATH)")
		tunnelCfg   = flag.String("tunnel-config", "", "your own Cloudflare tunnel for a fixed page address (default: tunnel.json in the -state folder, if there is one; see README)")
		verbose     = flag.Bool("verbose", false, "log every message")
		recordDir   = flag.String("record", "", "folder to record the session into: every message and the phones' logs (holds names and selfies)")
		pageLang    = flag.String("lang", "", "language of the page on every phone, for example ru or pt-BR (default: each phone's own)")
		demo        = flag.Bool("demo", false, "only publish the phone page and print a link to the list of its screens; no console needed")
	)
	flag.Parse()
	log.SetFlags(log.Ltime)

	if g := gameByID(*gameFlag); g != nil {
		game = g
	} else {
		fatal("unknown game %q: -game takes one of %s", *gameFlag, gameIDs())
	}
	if *pageLang != "" && !langRe.MatchString(*pageLang) {
		fatal("-lang takes a language code such as ru or pt-BR, not %q", *pageLang)
	}
	if *demo {
		runDemo(*pageDir, *pageURL, *cloudflared, *stateDir, *tunnelCfg, *pageLang)
		return
	}
	// From the environment only: a flag would show the secret in the process list.
	joinKey := os.Getenv("JOIN_KEY")
	if joinKey != "" && !secretRe.MatchString(joinKey) {
		fatal("JOIN_KEY: at least 16 letters, digits, - or _ (e.g. the output of  openssl rand -hex 16)")
	}
	consoleIP := net.ParseIP(*consoleFlag).To4()
	if *consoleFlag == "" {
		consoleIP = findConsole()
	} else if consoleIP == nil {
		fatal("%q is not an IP address, such as 192.168.1.50", *consoleFlag)
	}
	ownIP, err := localIPFor(consoleIP)
	if err != nil {
		fatal("cannot find this computer's address on the console's network: %v", err)
	}
	playerIPs := []net.IP{ownIP}
	for _, s := range strings.Split(*extraIPs, ",") {
		if s = strings.TrimSpace(s); s == "" {
			continue
		}
		ip := net.ParseIP(s).To4()
		if ip == nil || !isLocal(ip) {
			fatal("%s is not an address of this computer; add it first (see README)", s)
		}
		playerIPs = append(playerIPs, ip)
	}
	if *extraIPs == "" {
		playerIPs = append(playerIPs, moreAddresses(ownIP)...)
	}
	if err := os.MkdirAll(*stateDir, 0o700); err != nil {
		fatal("%v", err)
	}

	srv, err := server.Start(server.Config{
		UDPPort: *udpPort, LANIP: ownIP.String(), CertPath: filepath.Join(*stateDir, "cert.pem"),
		JoinKey: joinKey,
	})
	if err != nil {
		fatal("cannot start the phone endpoint: %v", err)
	}
	defer srv.Stop()

	base, setJoin, stopPage := publishPage(*pageDir, *pageURL, *cloudflared, *stateDir, *tunnelCfg)
	defer stopPage()
	joinURL, err := srv.JoinURL(base)
	if err != nil {
		fatal("%v", err)
	}
	joinURL += "&g=" + game.id // tells the page which game's screens to show
	joinURL += langParam(*pageLang)
	var rec *recorder
	if *recordDir != "" {
		if rec, err = newRecorder(*recordDir, game.id, time.Now()); err != nil {
			stopPage()
			fatal("cannot record: %v", err)
		}
		defer rec.close()
		joinURL += "&rec=1" // the page sends its log and shows the bug button
	}
	if setJoin != nil {
		// a fixed address under a secret path: the page gets the rest from here
		_, join, _ := strings.Cut(joinURL, "#")
		setJoin(join)
		joinURL = base
	}

	fmt.Println()
	if game.onePlayerPerIP {
		fmt.Printf("  Console: %s    players: up to %d (%s)\n", consoleIP, len(playerIPs), joinIPs(playerIPs))
	} else {
		fmt.Printf("  Console: %s    players: as many as the game takes (%s)\n", consoleIP, joinIPs(playerIPs))
	}
	fmt.Printf("  Start %s on the PS4, then on each phone open:\n", game.title)
	fmt.Println()
	fmt.Println("  " + joinURL)
	fmt.Println()
	printQR(joinURL)
	fmt.Println()
	if rec != nil {
		logf("recording to %s", rec.path)
	}
	logf("ready, press Ctrl-C to stop")

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	newBridge(bridgeConfig{consoleIP: consoleIP, playerIPs: playerIPs, verbose: *verbose, record: rec}, srv).run(ctx)
	logf("stopping")
}

// publishPage returns the public https address of the phone page, opening a
// tunnel to the local folder unless an address was given: the owner's own tunnel
// when it is configured, otherwise a quick one with a new random address.
// With the owner's own tunnel it also returns a function that takes the join parameters
// and hands them to the page, so the link is just the address; otherwise nil.
func publishPage(pageDir, pageURL, cloudflared, stateDir, tunnelCfg string) (string, func(join string), func()) {
	if pageURL != "" {
		return pageURL, nil, func() {}
	}
	own, ownPath, err := loadOwnTunnel(tunnelCfg, stateDir)
	if err != nil {
		fatal("own tunnel config %s: %v", ownPath, err)
	}
	if pageDir == "" {
		fatal("pass the phone page folder with -page, or its public address with -page-url")
	}
	if cloudflared == "" {
		exe, err := exec.LookPath("cloudflared")
		if err != nil {
			fatal("cloudflared is not installed (brew install cloudflared), or pass -page-url")
		}
		cloudflared = exe
	}
	cfg := pagehost.Config{
		Dir: pageDir, Cloudflared: cloudflared, PidFile: filepath.Join(stateDir, "cloudflared.pid"),
	}
	if own != nil {
		cfg.Token, cfg.PublicURL, cfg.PathPrefix, cfg.Listen = own.Token, own.URL(), own.Prefix(), own.Listen()
	}
	host, err := pagehost.Start(cfg)
	if err != nil {
		fatal("%v", err)
	}
	if own != nil {
		logf("connecting your own tunnel for %s (settings: %s)...", own.Hostname, ownPath)
	} else {
		logf("opening a temporary public address for the phone page...")
	}
	base, err := waitForTunnel(host)
	if err != nil {
		host.Stop()
		fatal("%v", err)
	}
	if own != nil {
		return base, host.SetJoin, host.Stop
	}
	return base, nil, host.Stop
}

// runDemo publishes the page and prints a link to the list of its screens,
// each shown with sample data. Nothing talks to a console.
func runDemo(pageDir, pageURL, cloudflared, stateDir, tunnelCfg, lang string) {
	if err := os.MkdirAll(stateDir, 0o700); err != nil {
		fatal("%v", err)
	}
	base, _, stopPage := publishPage(pageDir, pageURL, cloudflared, stateDir, tunnelCfg)
	defer stopPage()
	link := strings.TrimRight(base, "/") + "/#demo&g=" + game.id + langParam(lang)
	fmt.Println()
	fmt.Printf("  Screens of %s with sample data, no console needed. On a phone open:\n", game.title)
	fmt.Println()
	fmt.Println("  " + link)
	fmt.Println()
	printQR(link)
	fmt.Println()
	logf("ready, press Ctrl-C to stop")
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	<-ctx.Done()
	logf("stopping")
}

func fatal(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}

func defaultStateDir() string {
	if dir, err := os.UserConfigDir(); err == nil {
		return filepath.Join(dir, "playlink-bridge")
	}
	return ".playlink-bridge"
}

// localIPFor returns the local address the system would use to reach ip.
func localIPFor(ip net.IP) (net.IP, error) {
	c, err := net.DialUDP("udp4", nil, &net.UDPAddr{IP: ip, Port: consolePort})
	if err != nil {
		return nil, err
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).IP.To4(), nil
}

// findConsole looks for the console on the local network and asks which one
// to use when there are several.
func findConsole() net.IP {
	logf("looking for the console...")
	found := searchConsoles(searchTargets(), searchFor, searchSettle)
	var in io.Reader // nobody to ask unless this is a terminal
	if st, err := os.Stdin.Stat(); err == nil && st.Mode()&os.ModeCharDevice != 0 {
		in = os.Stdin
	}
	ip, err := chooseConsole(found, in, os.Stdout)
	if err != nil {
		fatal("%v", err)
	}
	for _, c := range found {
		if c.ip.Equal(ip) {
			logf("found %s", c)
		}
	}
	return ip
}

func isLocal(ip net.IP) bool {
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.Equal(ip) {
			return true
		}
	}
	return false
}

func joinIPs(ips []net.IP) string {
	parts := make([]string, len(ips))
	for i, ip := range ips {
		parts[i] = ip.String()
	}
	return strings.Join(parts, ", ")
}

func waitForTunnel(host *pagehost.Host) (string, error) {
	deadline := time.Now().Add(3 * time.Minute)
	for time.Now().Before(deadline) {
		state, url, detail := host.State()
		switch state {
		case pagehost.Ready:
			return url, nil
		case pagehost.Failed:
			logf("tunnel not up yet: %s", detail)
		}
		time.Sleep(time.Second)
	}
	return "", fmt.Errorf("the tunnel for the phone page did not come up; check the internet connection" +
		" (own tunnel: also its token, and that its public hostname points at http://localhost:<local_port>)")
}

func printQR(text string) {
	side, modules, err := server.QR(text)
	if err != nil {
		return
	}
	dark := func(x, y int) bool {
		return x >= 0 && y >= 0 && x < side && y < side && modules[y*side+x] != 0
	}
	const quiet = 2
	for y := -quiet; y < side+quiet; y += 2 {
		line := "  \x1b[30;47m"
		for x := -quiet; x < side+quiet; x++ {
			top, bottom := dark(x, y), dark(x, y+1)
			switch {
			case top && bottom:
				line += "█"
			case top:
				line += "▀"
			case bottom:
				line += "▄"
			default:
				line += " "
			}
		}
		fmt.Println(line + "\x1b[0m")
	}
}
