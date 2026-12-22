// Package unet speaks the low-level network protocol of Unity's UNET
// (NetworkTransport, "LLAPI") together with the HLAPI message framing on top
// of it, as far as the PlayLink game Frantics uses them. See docs/unet.md.
//
// Every value on the wire is big-endian except the HLAPI framing and a few
// fields noted below, which are little-endian.
package unet

import (
	"encoding/binary"
	"errors"
)

// Packet types of the system packets (connection id 0).
const (
	pktConnect    = 1
	pktDisconnect = 3
	pktPing       = 4
)

const (
	// maxPacket is the largest datagram either side sends.
	maxPacket = 1396
	// headerSize is the header of a data packet: connection id, packet id,
	// session id, acknowledgement base and mask.
	headerSize = 12
	// reliableBlock tags the block of reliable messages in a data packet.
	reliableBlock = 0xFF
	// combined marks a reliable item that holds several messages.
	combined = 0xFE
	// ackWindow is the number of message ids one acknowledgement covers.
	ackWindow = 32
)

var errShort = errors.New("unet: truncated packet")

// connectTail closes the connect request. It never changed between the
// original app's successful connections; the console refuses a connection
// whose value it does not accept (reason 10, a configuration mismatch).
var connectTail = []byte{0x00, 0x01, 0x00, 0x00, 0x01, 0x00, 0x03, 0x00, 0x8B, 0x8C, 0x60, 0xB5}

func encodeConnect(packetID, session uint16) []byte {
	b := []byte{0, 0, pktConnect}
	b = binary.BigEndian.AppendUint16(b, packetID)
	b = binary.BigEndian.AppendUint16(b, session)
	return append(b, connectTail...)
}

// ping is the keep-alive both sides send about every 1.5 seconds. It also
// opens the connection: the console's first ping is the answer to a connect.
type ping struct {
	packetID, session uint16
	connID            uint16 // the sender's own number for this connection
	peerConnID        uint16 // the other side's number for it, 1 until known
	sentAt            uint32 // sender's clock, milliseconds
	echo              uint32 // the other side's last sentAt
	delay             uint32 // milliseconds between receiving echo and sending this
	peerSession       uint16 // the other side's session id
}

const pingSize = 27

func encodePing(p ping) []byte {
	b := []byte{0, 0, pktPing}
	b = binary.BigEndian.AppendUint16(b, p.packetID)
	b = binary.BigEndian.AppendUint16(b, p.session)
	b = binary.BigEndian.AppendUint16(b, p.connID)
	b = binary.BigEndian.AppendUint16(b, p.peerConnID)
	b = binary.BigEndian.AppendUint32(b, p.sentAt)
	b = binary.BigEndian.AppendUint32(b, p.echo)
	b = binary.BigEndian.AppendUint32(b, p.delay)
	b = append(b, 0, 0)
	return binary.LittleEndian.AppendUint16(b, p.peerSession) // the one little-endian field
}

func decodePing(b []byte) (ping, error) {
	if len(b) < pingSize || b[2] != pktPing {
		return ping{}, errShort
	}
	return ping{
		packetID:    binary.BigEndian.Uint16(b[3:]),
		session:     binary.BigEndian.Uint16(b[5:]),
		connID:      binary.BigEndian.Uint16(b[7:]),
		peerConnID:  binary.BigEndian.Uint16(b[9:]),
		sentAt:      binary.BigEndian.Uint32(b[11:]),
		echo:        binary.BigEndian.Uint32(b[15:]),
		delay:       binary.BigEndian.Uint32(b[19:]),
		peerSession: binary.LittleEndian.Uint16(b[25:]),
	}, nil
}

// disconnectReason returns the reason in a disconnect packet; 10 means the
// console did not accept the connection settings.
func disconnectReason(b []byte) int {
	if len(b) < 4 || b[2] != pktDisconnect {
		return -1
	}
	return int(b[len(b)-1])
}

// header opens every data packet.
type header struct {
	conn     uint16 // the receiver's number for this connection
	packetID uint16
	session  uint16 // the sender's session id
	ackBase  uint16 // highest message id the mask covers, a multiple of 8
	ackMask  uint32 // bit 31 is ackBase-31, bit 0 is ackBase
}

func (h header) append(b []byte) []byte {
	b = binary.BigEndian.AppendUint16(b, h.conn)
	b = binary.BigEndian.AppendUint16(b, h.packetID)
	b = binary.BigEndian.AppendUint16(b, h.session)
	b = binary.BigEndian.AppendUint16(b, h.ackBase)
	return binary.BigEndian.AppendUint32(b, h.ackMask)
}

func decodeHeader(b []byte) (header, error) {
	if len(b) < headerSize {
		return header{}, errShort
	}
	return header{
		conn:     binary.BigEndian.Uint16(b),
		packetID: binary.BigEndian.Uint16(b[2:]),
		session:  binary.BigEndian.Uint16(b[4:]),
		ackBase:  binary.BigEndian.Uint16(b[6:]),
		ackMask:  binary.BigEndian.Uint32(b[8:]),
	}, nil
}

// acked lists the message ids an acknowledgement confirms.
func (h header) acked() []uint16 {
	var ids []uint16
	for i := 0; i < ackWindow; i++ {
		if h.ackMask&(1<<(31-i)) != 0 {
			ids = append(ids, h.ackBase-ackWindow+1+uint16(i))
		}
	}
	return ids
}

// appendLen writes a length of up to 0x7FFF: one byte below 0x80, else two
// with the top bit set.
func appendLen(b []byte, n int) []byte {
	if n < 0x80 {
		return append(b, byte(n))
	}
	return append(b, 0x80|byte(n>>8), byte(n))
}

func readLen(b []byte, o int) (n, next int, err error) {
	if o >= len(b) {
		return 0, 0, errShort
	}
	if b[o]&0x80 == 0 {
		return int(b[o]), o + 1, nil
	}
	if o+1 >= len(b) {
		return 0, 0, errShort
	}
	return int(b[o]&0x7F)<<8 | int(b[o+1]), o + 2, nil
}

// item is one transport message in a data packet. Its content starts with an
// order byte (the low byte of the message id for reliable messages, a counter
// for unreliable ones), then holds HLAPI messages.
type item struct {
	reliable bool
	id       uint16 // reliable only
	channel  byte
	content  []byte
}

// reliableItemSize is the encoded size of a reliable item with content of n
// bytes, with its wrapper.
func reliableItemSize(n int) int {
	inner := 3 + len(appendLen(nil, n)) + n
	return 1 + len(appendLen(nil, inner)) + inner
}

// encodeData builds a data packet. Each reliable item gets its own 0xFF
// wrapper, as the original app sends them; unreliable items follow.
func encodeData(h header, items []item) []byte {
	b := h.append(make([]byte, 0, maxPacket))
	for _, it := range items {
		if !it.reliable {
			continue
		}
		var one []byte
		one = binary.BigEndian.AppendUint16(one, it.id)
		one = append(one, it.channel)
		one = appendLen(one, len(it.content))
		one = append(one, it.content...)
		b = append(b, reliableBlock)
		b = appendLen(b, len(one))
		b = append(b, one...)
	}
	for _, it := range items {
		if it.reliable {
			continue
		}
		b = append(b, it.channel)
		b = appendLen(b, len(it.content))
		b = append(b, it.content...)
	}
	return b
}

// decodeData splits a data packet into its header and transport messages. A
// combined item is split into messages that share its id and order byte.
func decodeData(b []byte) (header, []item, error) {
	h, err := decodeHeader(b)
	if err != nil {
		return h, nil, err
	}
	var items []item
	o := headerSize
	for o < len(b) {
		tag := b[o]
		n, next, err := readLen(b, o+1)
		if err != nil || next+n > len(b) {
			return h, nil, errShort
		}
		body := b[next : next+n]
		o = next + n
		if tag != reliableBlock {
			items = append(items, item{channel: tag, content: body})
			continue
		}
		for q := 0; q < len(body); {
			if q+3 > len(body) {
				return h, nil, errShort
			}
			id, ch := binary.BigEndian.Uint16(body[q:]), body[q+2]
			q += 3
			if ch == combined {
				if q >= len(body) {
					return h, nil, errShort
				}
				ch = body[q]
				m, r, err := readLen(body, q+1)
				if err != nil || r+m > len(body) || m == 0 {
					return h, nil, errShort
				}
				sub := body[r : r+m]
				q = r + m
				order := sub[0]
				for s := 1; s < len(sub); {
					l, t, err := readLen(sub, s)
					if err != nil || t+l > len(sub) {
						return h, nil, errShort
					}
					items = append(items, item{reliable: true, id: id, channel: ch,
						content: append([]byte{order}, sub[t:t+l]...)})
					s = t + l
				}
				continue
			}
			m, r, err := readLen(body, q)
			if err != nil || r+m > len(body) {
				return h, nil, errShort
			}
			items = append(items, item{reliable: true, id: id, channel: ch, content: body[r : r+m]})
			q = r + m
		}
	}
	return h, items, nil
}
