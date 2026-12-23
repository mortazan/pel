package app

import "testing"

func TestRecValid(t *testing.T) {
	if !recValid(1, 1, 1, 1, false) {
		t.Fatal("نسخه‌های برابر باید معتبر باشند")
	}
	if recValid(1, 1, 2, 1, true) {
		t.Fatal("تغییر نسخه سخت باید حتی صفحه‌های بعدی را بی‌اعتبار کند")
	}
	if recValid(1, 1, 1, 2, false) {
		t.Fatal("تغییر نسخه نرم باید صفحه اول را بی‌اعتبار کند")
	}
	if !recValid(1, 1, 1, 2, true) {
		t.Fatal("تغییر نسخه نرم نباید پیمایش در حال انجام را بشکند")
	}
}

func TestAffVal(t *testing.T) {
	if affVal(0) != 0 {
		t.Fatal("صفر باید صفر بماند")
	}
	if affVal(5) <= 0 || affVal(-5) >= 0 {
		t.Fatal("علامت باید حفظ شود")
	}
	if -affVal(-5) <= affVal(5) {
		t.Fatal("اثر منفی باید سنگین‌تر از مثبت هم‌اندازه باشد")
	}
}

func TestSanitizeWQ(t *testing.T) {
	in := []wqItem{
		{K: "v", ID: 1, Slug: "a", Title: "x"},
		{K: "v", ID: 1, Slug: "a", Title: "dup"},
		{K: "x", ID: 2, Slug: "b"},
		{K: "r", ID: 0, Slug: "c"},
		{K: "r", ID: 3, Slug: "d", Cover: "javascript:alert(1)"},
	}
	out := sanitizeWQ(in)
	if len(out) != 2 {
		t.Fatalf("انتظار ۲ مورد معتبر، گرفته شد %d", len(out))
	}
	if out[1].Cover != "" {
		t.Fatal("نشانی کاور نامعتبر باید پاک شود")
	}
}

func TestPickDiverse(t *testing.T) {
	mk := func(id, artist int64, score float64) *recCand {
		c := &recCand{ArtistID: artist}
		c.ID = id
		c.Score = score
		return c
	}
	cs := []*recCand{mk(1, 1, 3.0), mk(2, 1, 2.9), mk(3, 1, 2.8), mk(4, 2, 2.0)}
	got := pickDiverse(cs, 3)
	want := []int64{1, 2, 4}
	if len(got) != 3 {
		t.Fatalf("انتظار ۳ مورد، گرفته شد %d", len(got))
	}
	for i, id := range want {
		if got[i].ID != id {
			t.Fatalf("جایگاه %d: انتظار %d، گرفته شد %d", i, id, got[i].ID)
		}
	}
}

func TestScoreCandNegativeAffinity(t *testing.T) {
	aff := recAff{"a:1": 5, "a:2": -4}
	a := &recCand{ArtistID: 1}
	a.ID = 1
	b := &recCand{ArtistID: 2}
	b.ID = 2
	scoreCand(a, aff, 7, 0)
	scoreCand(b, aff, 7, 0)
	if a.Score <= b.Score {
		t.Fatalf("مداح موردعلاقه باید بالاتر از مداح ناخواسته باشد: %v <= %v", a.Score, b.Score)
	}
	if a.best != "a:1" {
		t.Fatalf("دلیل باید مداح موردعلاقه باشد، گرفته شد %q", a.best)
	}
	if recReason(a, nil, map[string]bool{"a:1": true}) == "" {
		t.Fatal("دلیل پیشنهاد نباید خالی باشد")
	}
}
