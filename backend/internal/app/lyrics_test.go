package app

import "testing"

func TestParseLRCPartial(t *testing.T) {
	got := parseLRC("[00:01.00] یک\n[00:02.00] دو", "یک\nدو\nسه\nچهار")
	if len(got) != 4 || got[0].T != 1 || got[1].T != 2 || got[2].T != -1 || got[3].Text != "چهار" {
		t.Fatalf("partial: %+v", got)
	}
	if g := parseLRC("[00:01.00] a\n[00:02.00] b", "a\nb"); len(g) != 2 || g[1].T != 2 {
		t.Fatalf("full: %+v", g)
	}
	if g := parseLRC("", "a\nb"); len(g) != 2 || g[0].T != -1 {
		t.Fatalf("plain: %+v", g)
	}
	if g := parseLRC("[00:01.00] x", "a\nb"); len(g) != 1 || g[0].Text != "x" {
		t.Fatalf("mismatch: %+v", g)
	}
}
