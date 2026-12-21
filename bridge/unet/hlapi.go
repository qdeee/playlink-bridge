package unet

import (
	"encoding/binary"
	"errors"
)

// Message is one HLAPI message: a type and its payload. The framing on the
// wire is a little-endian u16 payload length, a u16 type, then the payload.
type Message struct {
	Type    uint16
	Payload []byte
}

// HLAPI message types the transport handles itself.
const (
	// TypeFragment carries a piece of a message too large for one packet.
	TypeFragment = 17
	// TypeReady and TypeSpawnFinished are standard HLAPI messages a client
	// sends and receives while joining.
	TypeSpawnFinished = 12
	TypeReady         = 35
)

const (
	// fragmentData is the size of one fragment's piece, as the original app
	// cuts them; with its 7 bytes of framing a fragment fills a packet.
	fragmentData = 1368
	// maxContent is the largest transport message content: an order byte and
	// HLAPI messages.
	maxContent = 1 + 4 + 3 + fragmentData
)

var errFraming = errors.New("unet: malformed HLAPI message")

func appendMessage(b []byte, m Message) []byte {
	b = binary.LittleEndian.AppendUint16(b, uint16(len(m.Payload)))
	b = binary.LittleEndian.AppendUint16(b, m.Type)
	return append(b, m.Payload...)
}

func splitMessages(b []byte) ([]Message, error) {
	var out []Message
	for q := 0; q < len(b); {
		if q+4 > len(b) {
			return nil, errFraming
		}
		n := int(binary.LittleEndian.Uint16(b[q:]))
		t := binary.LittleEndian.Uint16(b[q+2:])
		if q+4+n > len(b) {
			return nil, errFraming
		}
		out = append(out, Message{Type: t, Payload: b[q+4 : q+4+n]})
		q += 4 + n
	}
	return out, nil
}

// encodeContents turns one message into the HLAPI bytes of one or more
// transport messages, without their order byte. A message that does not fit
// one packet is cut into fragments, closed by an empty last fragment.
func encodeContents(m Message) [][]byte {
	whole := appendMessage(nil, m)
	if len(whole) <= maxContent-1 {
		return [][]byte{whole}
	}
	var out [][]byte
	for len(whole) > 0 {
		n := min(fragmentData, len(whole))
		piece := []byte{0}
		piece = binary.LittleEndian.AppendUint16(piece, uint16(n))
		piece = append(piece, whole[:n]...)
		out = append(out, appendMessage(nil, Message{Type: TypeFragment, Payload: piece}))
		whole = whole[n:]
	}
	last := appendMessage(nil, Message{Type: TypeFragment, Payload: []byte{1}})
	if len(out[len(out)-1])+len(last) <= maxContent-1 {
		out[len(out)-1] = append(out[len(out)-1], last...)
	} else {
		out = append(out, last)
	}
	return out
}

// reassembler joins fragments back into messages, one per direction.
type reassembler struct{ buf []byte }

// add takes the HLAPI messages of one transport message and returns the
// complete ones.
func (r *reassembler) add(msgs []Message) ([]Message, error) {
	var out []Message
	for _, m := range msgs {
		if m.Type != TypeFragment {
			out = append(out, m)
			continue
		}
		if len(m.Payload) >= 3 {
			n := int(binary.LittleEndian.Uint16(m.Payload[1:]))
			if 3+n > len(m.Payload) {
				return out, errFraming
			}
			r.buf = append(r.buf, m.Payload[3:3+n]...)
		}
		if len(m.Payload) > 0 && m.Payload[0] == 1 {
			whole, err := splitMessages(r.buf)
			r.buf = nil
			if err != nil {
				return out, err
			}
			out = append(out, whole...)
		}
	}
	return out, nil
}
