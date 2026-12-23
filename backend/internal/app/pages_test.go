package app

import "testing"

func TestMergePage(t *testing.T) {
	auto := func() []*PageItem {
		return []*PageItem{
			{Ref: "a", Title: "a", Href: "/a", Works: 3},
			{Ref: "b", Title: "b", Href: "/b", Image: "/b.jpg"},
			{Ref: "c", Title: "c", Href: "/c"},
		}
	}
	saved := []*PageItem{{Ref: "b", Title: "B2"}, {Ref: "a", Href: "/other", Hidden: true}, {Title: "x", Href: "/x"}, {Ref: "gone"}}
	got := mergePage(saved, auto())
	want := []string{"B2", "a", "x", "c"}
	if len(got) != len(want) {
		t.Fatalf("len %d", len(got))
	}
	for i, w := range want {
		if got[i].Title != w {
			t.Fatalf("%d: %s != %s", i, got[i].Title, w)
		}
	}
	if got[0].Image != "/b.jpg" || got[0].Href != "/b" || got[1].Href != "/other" || got[1].Works != 3 {
		t.Fatal("auto data not merged")
	}
	keepOnlyChanges(got, indexByRef(auto(), map[string]*PageItem{}))
	if got[0].Title != "B2" || got[0].Image != "" || got[0].Href != "" || got[3].Title != "" {
		t.Fatal("unchanged fields must be stored empty")
	}
	if v := visibleItems(got); len(v) != 3 {
		t.Fatalf("visible %d", len(v))
	}
}

func TestSafeLink(t *testing.T) {
	for s, ok := range map[string]bool{"/a": true, "https://x.ir": true, "//evil": false, "javascript:alert(1)": false, "": false} {
		if safeLink(s) != ok {
			t.Fatal(s)
		}
	}
}
