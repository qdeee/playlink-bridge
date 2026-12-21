// probe-frantics joins Frantics on a PS4 as a phone would and logs what the
// console sends, answering only the screen switches. It checks the UNET
// transport against a real console before any page talks to it.
//
//	go run ./cmd/probe-frantics -console 192.168.1.50
package main

import (
	"crypto/rand"
	"encoding/binary"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"playlink-bridge/unet"
)

// Frantics' own message types seen while joining.
const (
	typeHello        = 25500 // phone -> console: device id, client kind
	typeScreenLoaded = 25501 // phone -> console: echoes a screen switch
	typeScreen       = 25503 // console -> phone: switch to a named screen
	typeScreenGo     = 25504
	typePlayerData   = 25506 // console -> phone: a player's id, settings and picture
)

// clientKind closes the hello: the client build the console expects. The
// three bytes after it never changed in the original app.
var clientKind = []byte{0xF9, 0x4D, 0xF1}

func main() {
	consoleFlag := flag.String("console", "", "IP address of the PS4 (required)")
	verbose := flag.Bool("verbose", false, "log the bytes of every message")
	trace := flag.Bool("trace", false, "log every datagram")
	flag.Parse()
	log.SetFlags(log.Ltime | log.Lmicroseconds)
	ip := net.ParseIP(*consoleFlag).To4()
	if ip == nil {
		fmt.Fprintln(os.Stderr, "pass the PS4's address with -console")
		os.Exit(2)
	}
	device := newUUID()
	cfg := unet.Config{Console: &net.UDPAddr{IP: ip}}
	if *trace {
		cfg.Trace = func(out bool, b []byte) {
			dir := "<<"
			if out {
				dir = ">>"
			}
			log.Printf("%s %4d %x", dir, len(b), b[:min(len(b), 48)])
		}
	}
	conn, err := unet.Dial(cfg)
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()
	log.Printf("connecting to %s:%d from %s as device %s", ip, unet.ConsolePort, conn.LocalAddr(), device)

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	counts := map[uint16]int{}
	defer func() {
		log.Printf("messages received by type: %v", counts)
	}()
	for {
		select {
		case <-stop:
			return
		case ev, ok := <-conn.Events():
			if !ok {
				return
			}
			switch ev.Kind {
			case unet.Connected:
				log.Printf("connected; sending ready and hello")
				conn.Send(unet.Message{Type: unet.TypeReady})
				hello := appendString(nil, device)
				hello = appendString(hello, "MobilesV2")
				conn.Send(unet.Message{Type: typeHello, Payload: append(hello, clientKind...)})
			case unet.Closed:
				log.Printf("closed: %s", ev.Reason)
				return
			case unet.Received:
				m := ev.Message
				counts[m.Type]++
				describe(m, *verbose)
				if m.Type == typeScreen {
					if name, echo, ok := screenSwitch(m.Payload); ok {
						log.Printf(">>> screen %q: answering", name)
						conn.Send(unet.Message{Type: typeScreenLoaded, Payload: echo})
					}
				}
			}
		}
	}
}

func describe(m unet.Message, verbose bool) {
	var note string
	switch m.Type {
	case unet.TypeSpawnFinished:
		note = "spawn finished"
	case typePlayerData:
		if id, _, ok := readString(m.Payload, 0); ok {
			note = "player " + id
			if i := strings.Index(string(m.Payload), "JFIF"); i > 0 {
				note += " with a picture"
			}
		}
	case typeScreenGo:
		note = "screen go"
	}
	log.Printf("<- type %5d  %5d bytes  %s", m.Type, len(m.Payload), note)
	if verbose {
		n := min(len(m.Payload), 64)
		log.Printf("   %x", m.Payload[:n])
	}
}

// screenSwitch reads "u16, name" at the start of a screen switch; the phone
// answers with exactly those bytes.
func screenSwitch(p []byte) (name string, echo []byte, ok bool) {
	name, end, ok := readString(p, 2)
	if !ok {
		return "", nil, false
	}
	return name, append([]byte(nil), p[:end]...), true
}

// HLAPI strings are a little-endian u16 byte count, then UTF-8.
func appendString(b []byte, s string) []byte {
	b = binary.LittleEndian.AppendUint16(b, uint16(len(s)))
	return append(b, s...)
}

func readString(b []byte, o int) (string, int, bool) {
	if o+2 > len(b) {
		return "", 0, false
	}
	n := int(binary.LittleEndian.Uint16(b[o:]))
	if o+2+n > len(b) {
		return "", 0, false
	}
	return string(b[o+2 : o+2+n]), o + 2 + n, true
}

func newUUID() string {
	var u [16]byte
	rand.Read(u[:])
	u[6] = u[6]&0x0F | 0x40
	u[8] = u[8]&0x3F | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", u[0:4], u[4:6], u[6:8], u[8:10], u[10:16])
}
