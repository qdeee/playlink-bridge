// Wire format of the PlayLink companion protocol shared by That's You! and
// Knowledge is Power, as documented in docs/protocol.md (sections 1.3 to
// 1.7). Everything is little-endian UDP: the phone sends to the console on
// port 9066 and the console sends to the phone's IP on port 9060. The games
// differ only in the magic bytes that open each packet.
package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
)

// gameProfile holds what differs between the games on the wire.
type gameProfile struct {
	id    string // value of the page's "g" join parameter
	title string

	joinRequest  []byte // 7 bytes, then nonce, u32 length, UID
	joinResponse []byte // 7 bytes, then the nonce
	joinRefuse   []byte // 7 bytes, then the reason; nil when unknown
	data         []byte // 2 bytes
	message      []byte // 2 bytes
}

var (
	gameThatsYou = &gameProfile{
		id: "thatsyou", title: "That's You!",
		joinRequest:  []byte{0xC1, 0x7C, 0xDC, 0x01, 0x43, 0xCF, 0x93},
		joinResponse: []byte{0x6A, 0xE4, 0x41, 0x2E, 0xB9, 0x41, 0xC1},
		joinRefuse:   []byte{0x98, 0xAB, 0x64, 0x59, 0x44, 0x4E, 0x2D},
		data:         []byte{0x79, 0x22},
		message:      []byte{0x31, 0x54},
	}
	// Taken from a capture of the original app; no refusal was ever captured.
	gameKnowledge = &gameProfile{
		id: "kip", title: "Knowledge is Power",
		joinRequest:  []byte{0x0C, 0x89, 0xE8, 0x84, 0x61, 0x03, 0xF4},
		joinResponse: []byte{0x4E, 0xDD, 0x96, 0x66, 0x3B, 0x27, 0x4F},
		data:         []byte{0xAE, 0x7F},
		message:      []byte{0x33, 0x29},
	}
	games = []*gameProfile{gameThatsYou, gameKnowledge}

	// game is the one this process serves; set once at start-up.
	game = gameThatsYou

	magicAck        = []byte{0x8A, 0x33}
	magicBatchBegin = []byte{0x84, 0x12, 0x40, 0xEE}
	magicBatchEnd   = []byte{0x32, 0x90}
)

func gameByID(id string) *gameProfile {
	for _, g := range games {
		if g.id == id {
			return g
		}
	}
	return nil
}

const (
	consolePort    = 9066
	phonePort      = 9060
	jsonTransferID = -7503
	partHeaderSize = 22
	maxPartData    = 1002
	maxParts       = 128
	ackSize        = 38
	// The console's receive side accepts at most 128 parts per transfer.
	maxMessageSize = maxParts * maxPartData
)

var errWire = errors.New("malformed datagram")

func encodeJoinRequest(nonce byte, uid string) []byte {
	b := make([]byte, 0, 12+len(uid))
	b = append(b, game.joinRequest...)
	b = append(b, nonce)
	b = binary.LittleEndian.AppendUint32(b, uint32(len(uid)))
	return append(b, uid...)
}

// decodeJoinRequest is used by the test console.
func decodeJoinRequest(b []byte) (nonce byte, uid string, ok bool) {
	if len(b) < 12 || !bytes.HasPrefix(b, game.joinRequest) {
		return 0, "", false
	}
	n := int(binary.LittleEndian.Uint32(b[8:]))
	if n < 0 || 12+n > len(b) {
		return 0, "", false
	}
	return b[7], string(b[12 : 12+n]), true
}

type dataPart struct {
	transferID int32
	numParts   int
	index      int
	offset     int
	data       []byte
}

func encodeDataPart(p dataPart) []byte {
	b := make([]byte, 0, partHeaderSize+len(p.data))
	b = append(b, game.data...)
	b = binary.LittleEndian.AppendUint32(b, uint32(p.transferID))
	b = binary.LittleEndian.AppendUint32(b, uint32(p.numParts))
	b = binary.LittleEndian.AppendUint32(b, uint32(p.index))
	b = binary.LittleEndian.AppendUint32(b, uint32(len(p.data)))
	b = binary.LittleEndian.AppendUint32(b, uint32(p.offset))
	return append(b, p.data...)
}

func decodeDataPart(b []byte) (dataPart, error) {
	if len(b) < partHeaderSize {
		return dataPart{}, errWire
	}
	p := dataPart{
		transferID: int32(binary.LittleEndian.Uint32(b[2:])),
		numParts:   int(int32(binary.LittleEndian.Uint32(b[6:]))),
		index:      int(int32(binary.LittleEndian.Uint32(b[10:]))),
		offset:     int(int32(binary.LittleEndian.Uint32(b[18:]))),
	}
	size := int(int32(binary.LittleEndian.Uint32(b[14:])))
	if p.numParts <= 0 || p.numParts > maxParts || p.index < 0 || p.index >= p.numParts ||
		size <= 0 || partHeaderSize+size > len(b) || p.offset < 0 || p.offset+size > maxParts*1024 {
		return dataPart{}, errWire
	}
	p.data = b[partHeaderSize : partHeaderSize+size]
	return p, nil
}

// An ack names a transfer and carries one bit per part that is still
// missing; all zero means the transfer is complete.
type ack struct {
	transferID int32
	missing    [4]uint64
}

func (a ack) complete() bool { return a.missing == [4]uint64{} }

func (a ack) isMissing(part int) bool { return a.missing[part/64]&(1<<(part%64)) != 0 }

func encodeAck(a ack) []byte {
	b := make([]byte, 0, ackSize)
	b = append(b, magicAck...)
	b = binary.LittleEndian.AppendUint32(b, uint32(a.transferID))
	for _, m := range a.missing {
		b = binary.LittleEndian.AppendUint64(b, m)
	}
	return b
}

func decodeAck(b []byte) (ack, error) {
	if len(b) < ackSize {
		return ack{}, errWire
	}
	a := ack{transferID: int32(binary.LittleEndian.Uint32(b[2:]))}
	for i := range a.missing {
		a.missing[i] = binary.LittleEndian.Uint64(b[6+8*i:])
	}
	return a, nil
}

// A segment is one application message: JSON when id is jsonTransferID,
// otherwise raw content announced by a JSON header with the same TransferID.
type segment struct {
	id   int32
	data []byte
}

func encodeMessage(id int32, payload []byte) []byte {
	b := make([]byte, 0, 10+len(payload))
	b = append(b, game.message...)
	b = binary.LittleEndian.AppendUint32(b, uint32(id))
	b = binary.LittleEndian.AppendUint32(b, uint32(len(payload)))
	return append(b, payload...)
}

func encodeBatch(outerID int32, segs []segment) []byte {
	var body []byte
	body = append(body, magicBatchBegin...)
	for _, s := range segs {
		body = binary.LittleEndian.AppendUint32(body, uint32(len(s.data)))
		body = binary.LittleEndian.AppendUint32(body, uint32(s.id))
		body = append(body, s.data...)
	}
	body = append(body, magicBatchEnd...)
	return encodeMessage(outerID, body)
}

// decodeMessage returns the segments of one reassembled network message.
func decodeMessage(b []byte) ([]segment, error) {
	if len(b) < 10 || !bytes.HasPrefix(b, game.message) {
		return nil, fmt.Errorf("message without the %x header", game.message)
	}
	id := int32(binary.LittleEndian.Uint32(b[2:]))
	n := int(int32(binary.LittleEndian.Uint32(b[6:])))
	if n <= 0 || 10+n != len(b) {
		return nil, fmt.Errorf("message length %d does not match %d bytes", n, len(b)-10)
	}
	payload := b[10:]
	if !bytes.HasPrefix(payload, magicBatchBegin) {
		return []segment{{id, payload}}, nil
	}
	var segs []segment
	pos := len(magicBatchBegin)
	for pos+8 <= len(payload) {
		size := int(int32(binary.LittleEndian.Uint32(payload[pos:])))
		segID := int32(binary.LittleEndian.Uint32(payload[pos+4:]))
		pos += 8
		if size < 0 || pos+size > len(payload) {
			return nil, fmt.Errorf("batch segment of %d bytes overruns the message", size)
		}
		segs = append(segs, segment{segID, payload[pos : pos+size]})
		pos += size
	}
	if !bytes.Equal(payload[pos:], magicBatchEnd) {
		return nil, errors.New("batch without its end marker")
	}
	return segs, nil
}
