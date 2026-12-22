package main

import "testing"

func TestLangParam(t *testing.T) {
	if langParam("") != "" || langParam("ru") != "&lang=ru" {
		t.Fatal("wrong link part")
	}
	for lang, ok := range map[string]bool{"ru": true, "pt-BR": true, "russian": false, "ru&x=1": false} {
		if langRe.MatchString(lang) != ok {
			t.Errorf("%q accepted: %v", lang, !ok)
		}
	}
}
