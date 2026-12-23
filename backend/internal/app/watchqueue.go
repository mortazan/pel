package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// صف تماشا (ویدئو و ریلز) کاربر؛ برای همگام‌سازی بین دستگاه‌ها. نسخه (rev) برای تشخیص تداخل است.
type wqItem struct {
	K      string `json:"k"`
	ID     int64  `json:"id"`
	Slug   string `json:"slug"`
	Title  string `json:"title"`
	Cover  string `json:"cover,omitempty"`
	Artist string `json:"artist,omitempty"`
}

func sanitizeWQ(in []wqItem) []wqItem {
	out := make([]wqItem, 0, len(in))
	seen := map[string]bool{}
	for _, x := range in {
		if (x.K != "v" && x.K != "r") || x.ID <= 0 || x.Slug == "" || len(x.Slug) > 200 {
			continue
		}
		key := fmt.Sprintf("%s:%d", x.K, x.ID)
		if seen[key] {
			continue
		}
		seen[key] = true
		x.Title = clip(x.Title, 300)
		x.Artist = clip(x.Artist, 200)
		if len(x.Cover) > 500 || !(strings.HasPrefix(x.Cover, "/") || strings.HasPrefix(x.Cover, "https://") || strings.HasPrefix(x.Cover, "http://")) {
			x.Cover = ""
		}
		out = append(out, x)
		if len(out) >= 100 {
			break
		}
	}
	return out
}

func (a *App) loadWQ(r *http.Request) (json.RawMessage, int64, bool) {
	var raw string
	var rev int64
	if a.DB.QueryRow(r.Context(), `SELECT items::text, rev FROM watch_queue WHERE user_id=$1`, uid(r)).Scan(&raw, &rev) != nil {
		return json.RawMessage("[]"), 0, false
	}
	return json.RawMessage(raw), rev, true
}

func (a *App) GetWatchQueue(w http.ResponseWriter, r *http.Request) {
	items, rev, _ := a.loadWQ(r)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]any{"items": items, "rev": rev})
}

// PutWatchQueue فقط وقتی rev کلاینت با سرور برابر باشد ذخیره می‌کند؛ وگرنه ۴۰۹ با وضعیت فعلی سرور.
func (a *App) PutWatchQueue(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Items []wqItem `json:"items"`
		Rev   int64    `json:"rev"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	if !a.rateLimit(r.Context(), fmt.Sprintf("wq:%d", uid(r)), 120, time.Minute) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	items := sanitizeWQ(in.Items)
	b, _ := json.Marshal(items)
	var rev int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO watch_queue(user_id,items,rev) VALUES($1,$2::jsonb,1)
ON CONFLICT (user_id) DO UPDATE SET items=EXCLUDED.items, rev=watch_queue.rev+1, updated_at=now() WHERE watch_queue.rev=$3 RETURNING rev`,
		uid(r), string(b), in.Rev).Scan(&rev)
	w.Header().Set("Cache-Control", "private, no-store")
	if err == nil {
		writeJSON(w, 200, map[string]any{"items": items, "rev": rev})
		return
	}
	cur, crev, ok := a.loadWQ(r)
	if !ok {
		httpErr(w, 500, "ذخیره صف ممکن نشد")
		return
	}
	writeJSON(w, 409, map[string]any{"items": cur, "rev": crev, "conflict": true})
}
