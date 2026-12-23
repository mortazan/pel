package app

import "testing"

func TestTagSlug(t *testing.T) {
	cases := map[string]string{
		"محرم": "محرم", "  شب   قدر ": "شب-قدر", "#روضه!!": "روضه", "كمیل": "کمیل",
		"a b-C": "a-b-c", "": "", "!!!": "", "دعای  کمیل ۱۲": "دعای-کمیل-12",
	}
	for in, want := range cases {
		if got := tagSlug(in); got != want {
			t.Errorf("tagSlug(%q) = %q, want %q", in, got, want)
		}
	}
}
