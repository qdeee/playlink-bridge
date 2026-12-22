package unet

import (
	"encoding/binary"
	"net"
	"sync"
	"time"
)

// Console is a minimal console end of a connection, for tests: it accepts
// one client, hands over its messages and sends messages back.
type Console struct {
	conn     *net.UDPConn
	Messages chan Message
	// ConnID is the console's number for the connection: 1 for the first
	// player, more for later ones. Set it before the client connects.
	ConnID uint16

	mu    sync.Mutex
	link  *link
	peer  *net.UDPAddr
	inbox []Message
	done  chan struct{}
	wg    sync.WaitGroup
}

// ListenConsole starts a console on ip with a free port.
func ListenConsole(ip net.IP) (*Console, error) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ip})
	if err != nil {
		return nil, err
	}
	c := &Console{conn: conn, Messages: make(chan Message, 64), ConnID: 1, done: make(chan struct{})}
	c.wg.Add(2)
	go c.readLoop()
	go c.tickLoop()
	return c, nil
}

// Port is the UDP port to connect to.
func (c *Console) Port() int { return c.conn.LocalAddr().(*net.UDPAddr).Port }

// Send queues a reliable message for the client.
func (c *Console) Send(m Message) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.link != nil {
		c.link.send(m)
	}
}

// Close stops the console.
func (c *Console) Close() {
	close(c.done)
	c.conn.Close()
	c.wg.Wait()
}

func (c *Console) readLoop() {
	defer c.wg.Done()
	buf := make([]byte, 2048)
	for {
		n, from, err := c.conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		b := buf[:n]
		now := time.Now()
		c.mu.Lock()
		if c.link == nil && n >= 7 && b[0] == 0 && b[1] == 0 && b[2] == pktConnect {
			c.peer = from
			c.link = newLink(now, func(out []byte) { c.conn.WriteToUDP(out, from) },
				func(m Message) {
					c.inbox = append(c.inbox, Message{Type: m.Type, Payload: append([]byte(nil), m.Payload...)})
				})
			c.link.connID = c.ConnID
			c.link.connected = true
			c.link.peerSession = uint16(b[5])<<8 | uint16(b[6])
			c.link.sendPing(now) // accepts the connection
		} else if c.link != nil && from.String() == c.peer.String() && c.addressed(b) {
			c.link.onDatagram(b, now)
		}
		got := c.inbox
		c.inbox = nil
		c.mu.Unlock()
		for _, m := range got {
			select {
			case c.Messages <- m:
			case <-c.done:
				return
			}
		}
	}
}

// addressed reports whether a packet names this connection by the console's
// number, as the real console demands.
func (c *Console) addressed(b []byte) bool {
	if n := binary.BigEndian.Uint16(b); n != 0 {
		return n == c.ConnID
	}
	p, err := decodePing(b)
	return err != nil || p.peerConnID == c.ConnID
}

func (c *Console) tickLoop() {
	defer c.wg.Done()
	t := time.NewTicker(tickEvery)
	defer t.Stop()
	for {
		select {
		case <-c.done:
			return
		case now := <-t.C:
			c.mu.Lock()
			if c.link != nil {
				c.link.tick(now)
			}
			c.mu.Unlock()
		}
	}
}
