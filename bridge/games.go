// The games the bridge can serve. On the wire they differ only in the magic
// bytes that open each packet; everything else in this package is common.
package main

import "strings"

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

	// game is the one this process serves; set once at start-up (-game).
	game *gameProfile
)

func gameByID(id string) *gameProfile {
	for _, g := range games {
		if g.id == id {
			return g
		}
	}
	return nil
}

// gameIDs lists the ids -game accepts.
func gameIDs() string {
	ids := make([]string, len(games))
	for i, g := range games {
		ids[i] = g.id
	}
	return strings.Join(ids, ", ")
}
