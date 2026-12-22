package server

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
)

// derivedString returns n characters from [A-Za-z0-9] that follow from key
// and label alone, without modulo bias. Different labels give unrelated
// strings, and the key cannot be worked out from them.
func derivedString(key, label string, n int) string {
	out := make([]byte, 0, n)
	for block := uint32(0); len(out) < n; block++ {
		m := hmac.New(sha256.New, []byte(key))
		m.Write([]byte("playlink-bridge join " + label))
		_ = binary.Write(m, binary.BigEndian, block)
		for _, c := range m.Sum(nil) {
			if c < 248 && len(out) < n { // 248 = 4 * 62
				out = append(out, alnum[int(c)%len(alnum)])
			}
		}
	}
	return string(out)
}

// joinSecrets returns the ufrag, password and token of the join link: new
// random ones, or with a key always the same ones for that key.
func joinSecrets(key string) (ufrag, pwd, token string) {
	if key == "" {
		return RandomString(8), RandomString(24), RandomString(16)
	}
	return derivedString(key, "ufrag", 8), derivedString(key, "pwd", 24), derivedString(key, "token", 16)
}
