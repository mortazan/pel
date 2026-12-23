package app

import (
	"context"
	"strings"
	"unicode/utf8"
)

// verseTokens کلمه‌های جست‌وجو را نرمال‌سازی می‌کند (حداکثر ۶ کلمه با حداقل ۲ نویسه).
func verseTokens(q string) []string {
	var out []string
	for _, t := range strings.Fields(normFA(q)) {
		if utf8.RuneCountInString(t) >= 2 && len(out) < 6 {
			out = append(out, t)
		}
	}
	return out
}

// bestVerse مصرعِ زمان‌بندی‌شده‌ای را برمی‌گرداند که بیشترین کلمه جست‌وجو را دارد.
func bestVerse(lrc string, toks []string) (text string, t float64, ok bool) {
	best := 0
	for _, l := range parseLRC(lrc, "") {
		if l.T < 0 {
			continue
		}
		n := 0
		nt := normFA(l.Text)
		for _, tk := range toks {
			if strings.Contains(nt, tk) {
				n++
			}
		}
		if n > best {
			best, text, t, ok = n, l.Text, l.T, true
			if n == len(toks) {
				break
			}
		}
	}
	return
}

// addVerses برای نتیجه‌هایی که با متن شعر پیدا شده‌اند، مصرع و لحظه آن را اضافه می‌کند
// تا کاربر مستقیم به همان مصرع برود (/m/slug?t=ثانیه). فقط یک پرس‌وجوی گروهی برای کل صفحه نتیجه‌ها.
func (a *App) addVerses(ctx context.Context, hits []map[string]any, q string) {
	toks := verseTokens(q)
	if len(toks) == 0 {
		return
	}
	idx := map[int64]int{}
	ids := []int64{}
	for i, h := range hits {
		if _, has := h["snippet"]; !has {
			continue
		}
		if f, ok := h["id"].(float64); ok {
			idx[int64(f)] = i
			ids = append(ids, int64(f))
		}
	}
	if len(ids) == 0 {
		return
	}
	rows, err := a.DB.Query(ctx, `SELECT media_id,lrc FROM lyrics WHERE media_id = ANY($1) AND lrc <> ''`, ids)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var lrc string
		if rows.Scan(&id, &lrc) != nil {
			continue
		}
		if text, t, ok := bestVerse(lrc, toks); ok {
			hits[idx[id]]["verse"] = map[string]any{"t": t, "text": text}
		}
	}
}
