package unet

import (
	"fmt"
	"net"
	"sync"
	"time"
)

// ConsolePort is the UDP port Frantics listens on.
const ConsolePort = 7655

const tickEvery = 10 * time.Millisecond

// EventKind tells what an Event reports.
type EventKind int

const (
	Connected EventKind = iota
	Received
	Closed
)

// Event is something that happened on a connection.
type Event struct {
	Kind    EventKind
	Message Message // Received
	Reason  string  // Closed
}

// Config says where to connect from and to.
type Config struct {
	LocalIP net.IP       // nil: any address
	Console *net.UDPAddr // port 0 means ConsolePort
	// Trace, when set, sees every datagram: out is true for what this side sends.
	Trace func(out bool, b []byte)
}

// Conn is a client connection to a console. Its events arrive in order on
// Events until a Closed event, after which the channel is closed.
type Conn struct {
	conn   *net.UDPConn
	peer   *net.UDPAddr
	trace  func(bool, []byte)
	events chan Event

	mu    sync.Mutex
	link  *link
	inbox []Event

	stop     chan struct{}
	stopOnce sync.Once
	wg       sync.WaitGroup
}

// Dial starts connecting; it does not wait for the console to answer.
func Dial(cfg Config) (*Conn, error) {
	peer := *cfg.Console
	if peer.Port == 0 {
		peer.Port = ConsolePort
	}
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: cfg.LocalIP})
	if err != nil {
		return nil, fmt.Errorf("cannot open a socket: %w", err)
	}
	c := &Conn{conn: conn, peer: &peer, trace: cfg.Trace, events: make(chan Event, 256), stop: make(chan struct{})}
	c.link = newLink(time.Now(), c.write, func(m Message) {
		m.Payload = append([]byte(nil), m.Payload...)
		c.inbox = append(c.inbox, Event{Kind: Received, Message: m})
	})
	c.wg.Add(2)
	go c.readLoop()
	go c.tickLoop()
	go func() {
		c.wg.Wait()
		close(c.events)
	}()
	return c, nil
}

// LocalAddr is the address the console sees.
func (c *Conn) LocalAddr() *net.UDPAddr { return c.conn.LocalAddr().(*net.UDPAddr) }

// Events delivers what happens on the connection.
func (c *Conn) Events() <-chan Event { return c.events }

// Send queues a message on the reliable, ordered channel.
func (c *Conn) Send(m Message) {
	c.mu.Lock()
	c.link.send(m)
	c.mu.Unlock()
}

// SendUnreliable queues a message on the unreliable channel the original
// app uses for tilt and stick streams.
func (c *Conn) SendUnreliable(m Message) {
	c.mu.Lock()
	c.link.sendUnreliable(m)
	c.mu.Unlock()
}

// Close stops the connection without telling the console, which notices
// after its time-out, as it does when a phone app is closed.
func (c *Conn) Close() {
	c.stopOnce.Do(func() {
		close(c.stop)
		c.conn.Close()
	})
	c.wg.Wait()
}

func (c *Conn) write(b []byte) {
	if c.trace != nil {
		c.trace(true, b)
	}
	c.conn.WriteToUDP(b, c.peer)
}

func (c *Conn) readLoop() {
	defer c.wg.Done()
	buf := make([]byte, 2048)
	for {
		n, from, err := c.conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		if !from.IP.Equal(c.peer.IP) || from.Port != c.peer.Port {
			continue
		}
		if c.trace != nil {
			c.trace(false, buf[:n])
		}
		c.mu.Lock()
		was := c.link.connected
		c.link.onDatagram(buf[:n], time.Now())
		if !was && c.link.connected {
			c.inbox = append([]Event{{Kind: Connected}}, c.inbox...)
		}
		inbox := c.inbox
		c.inbox = nil
		c.mu.Unlock()
		for _, ev := range inbox {
			if !c.emit(ev) {
				return
			}
		}
	}
}

func (c *Conn) emit(ev Event) bool {
	select {
	case c.events <- ev:
		return true
	case <-c.stop:
		return false
	}
}

func (c *Conn) tickLoop() {
	defer c.wg.Done()
	t := time.NewTicker(tickEvery)
	defer t.Stop()
	for {
		select {
		case <-c.stop:
			return
		case now := <-t.C:
			c.mu.Lock()
			c.link.tick(now)
			reason := c.link.dead(now)
			c.mu.Unlock()
			if reason != "" {
				c.emit(Event{Kind: Closed, Reason: reason})
				c.stopOnce.Do(func() {
					close(c.stop)
					c.conn.Close()
				})
				return
			}
		}
	}
}
