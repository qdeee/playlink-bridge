package main

import "testing"

func TestJoinKeyForm(t *testing.T) {
	for key, ok := range map[string]bool{
		"0123456789abcdef0123456789abcdef": true, "made_up-key-of-letters": true,
		"short": false, "has a space in the middle": false, "": false,
	} {
		if secretRe.MatchString(key) != ok {
			t.Errorf("%q accepted: %v", key, !ok)
		}
	}
}
