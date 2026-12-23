package app

import (
	"fmt"
	"net/http"
	"strings"
)

func hitStr(h map[string]any, k string) string {
	s, _ := h[k].(string)
	return s
}

func hitID(h map[string]any) int64 {
	if f, ok := h["id"].(float64); ok {
		return int64(f)
	}
	return 0
}

// Assistant به آرشیو منتشرشده متصل است و فقط بر اساس آثار پیداشده پاسخ می‌دهد.
func (a *App) Assistant(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Question string `json:"question"`
	}
	if !decode(r, &in) || strings.TrimSpace(in.Question) == "" || len(in.Question) > 500 {
		httpErr(w, 400, "پرسش نامعتبر است")
		return
	}
	if !a.rateLimit(r.Context(), "ai:"+clientIP(r), 20, 10*60e9) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	hits, err := a.searchHits(r.Context(), in.Question, 8)
	if err != nil {
		httpErr(w, 502, "جست‌وجو در دسترس نیست")
		return
	}
	sources := []map[string]string{}
	var ctxb strings.Builder
	for i, h := range hits {
		lyr := hitStr(h, "lyrics")
		if len([]rune(lyr)) > 400 {
			lyr = string([]rune(lyr)[:400])
		}
		fmt.Fprintf(&ctxb, "[%d] slug=%s | عنوان=%s | مداح=%s | متن=%s\n", i+1, hitStr(h, "slug"), hitStr(h, "title"), hitStr(h, "artist"), lyr)
		sources = append(sources, map[string]string{"slug": hitStr(h, "slug"), "title": hitStr(h, "title"), "artist": hitStr(h, "artist")})
	}
	if len(hits) == 0 {
		writeJSON(w, 200, map[string]any{"answer": "اثری مرتبط با پرسش شما در آرشیو پیدا نشد.", "sources": sources})
		return
	}
	system := "تو دستیار آرشیو Plan3 هستی. فقط بر اساس فهرست آثار داده‌شده پاسخ بده و شماره منبع را ذکر کن. " +
		"اگر پاسخ در فهرست نیست، صریحاً بگو پیدا نشد. هرگز شعر، حدیث، آیه یا اطلاعات تاریخی از خودت نساز و به کسی نسبت نده."
	ans, err := a.chat(r.Context(), system, "پرسش: "+in.Question+"\n\nآثار آرشیو:\n"+ctxb.String())
	if err != nil {
		writeJSON(w, 200, map[string]any{"answer": "", "sources": sources, "note": "هوش مصنوعی پیکربندی نشده؛ فقط آثار مرتبط نمایش داده شد."})
		return
	}
	writeJSON(w, 200, map[string]any{"answer": ans, "sources": sources})
}

// AssistantPlaylist از موجودی واقعی سایت یک پلی‌لیست با مدت تقریبی درخواستی می‌سازد.
func (a *App) AssistantPlaylist(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Prompt  string `json:"prompt"`
		Minutes int    `json:"minutes"`
	}
	if !decode(r, &in) || strings.TrimSpace(in.Prompt) == "" || in.Minutes <= 0 || in.Minutes > 600 {
		httpErr(w, 400, "prompt و minutes (۱ تا ۶۰۰) لازم است")
		return
	}
	hits, err := a.searchHits(r.Context(), in.Prompt, 60)
	if err != nil {
		httpErr(w, 502, "جست‌وجو در دسترس نیست")
		return
	}
	ids := []int64{}
	for _, h := range hits {
		if id := hitID(h); id != 0 {
			ids = append(ids, id)
		}
	}
	rows, err := a.rowsJSON(r.Context(), `SELECT `+cardCols+` FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.id=ANY($1) AND m.status='published'`, ids)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	byID := map[int64]map[string]any{}
	for _, x := range rows {
		if id, ok := x["id"].(int64); ok {
			byID[id] = x
		}
	}
	target := int64(in.Minutes * 60)
	var total int64
	out := []map[string]any{}
	for _, id := range ids {
		x, ok := byID[id]
		if !ok {
			continue
		}
		d := int64(0)
		if v, ok := x["duration_sec"].(int32); ok {
			d = int64(v)
		}
		if total+d > target+target/10 && len(out) > 0 {
			continue
		}
		out = append(out, x)
		total += d
		if total >= target {
			break
		}
	}
	writeJSON(w, 200, map[string]any{"items": out, "total_duration_sec": total, "requested_minutes": in.Minutes})
}
