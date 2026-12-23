package app

import (
	"testing"
	"time"
)

func TestHijriAndOccasionWeight(t *testing.T) {
	// ۱ محرم ۱۴۴۸ در ام‌القری برابر ۱۶ ژوئن ۲۰۲۶ است
	now := time.Date(2026, 6, 16, 12, 0, 0, 0, tehran)
	if h := hijriOf(now, 0); h != (hijriDate{1448, 1, 1}) {
		t.Fatalf("hijri: %+v", h)
	}
	if h := hijriOf(now, -1); h.M != 12 || h.Y != 1447 {
		t.Fatalf("offset: %+v", h)
	}
	if w := occasionWeight(1, 1, 0, now); w != 1 {
		t.Fatalf("today: %v", w)
	}
	if w := occasionWeight(1, 3, 0, now); w < 0.79 || w > 0.81 {
		t.Fatalf("soon: %v", w)
	}
	if w := occasionWeight(1, 1, 0, now.AddDate(0, 0, 1)); w < 0.49 || w > 0.51 {
		t.Fatalf("yesterday: %v", w)
	}
	if occasionWeight(1, 20, 0, now) != 0 || occasionWeight(1, 0, 0, now) != 0.3 || occasionWeight(0, 0, 0, now) != 0 {
		t.Fatal("window")
	}
}
