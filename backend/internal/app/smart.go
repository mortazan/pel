package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/go-chi/chi/v5"
)

type Rules struct {
	Artist     string   `json:"artist"`
	Categories []string `json:"categories"`
	Kind       string   `json:"kind"`
	MinDur     int      `json:"min_duration"`
	MaxDur     int      `json:"max_duration"`
}

func (a *App) smartQuery(ctx context.Context, ru Rules, pinned, excluded []int64, sort string, limit int) ([]map[string]any, error) {
	sql := `SELECT ` + cardCols + ` FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.status='published'`
	args := []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		sql += fmt.Sprintf(" AND "+cond, len(args))
	}
	if ru.Artist != "" {
		add("a.slug=$%d", ru.Artist)
	}
	if ru.Kind == "audio" || ru.Kind == "video" {
		add("m.kind=$%d", ru.Kind)
	}
	for _, c := range ru.Categories {
		add("EXISTS (SELECT 1 FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id AND c.slug=$%d)", c)
	}
	if ru.MinDur > 0 {
		add("COALESCE(m.duration_sec,0)>=$%d", ru.MinDur)
	}
	if ru.MaxDur > 0 {
		add("COALESCE(m.duration_sec,0)<=$%d", ru.MaxDur)
	}
	if len(excluded) > 0 {
		add("NOT (m.id = ANY($%d))", excluded)
	}
	order := ""
	if len(pinned) > 0 {
		args = append(args, pinned)
		order = fmt.Sprintf("(m.id = ANY($%d)) DESC, ", len(args))
	}
	switch sort {
	case "popular":
		order += "m.views DESC, m.id DESC"
	case "duration":
		order += "m.duration_sec DESC NULLS LAST, m.id DESC"
	case "random":
		order += "random()"
	default:
		order += "m.id DESC"
	}
	args = append(args, limit)
	sql += " ORDER BY " + order + fmt.Sprintf(" LIMIT $%d", len(args))
	return a.rowsJSON(ctx, sql, args...)
}

func (a *App) SmartList(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,slug,title,COALESCE(cover_url,'') AS cover_url FROM smart_playlists ORDER BY id DESC`)
}

func (a *App) loadSmart(r *http.Request, slug string) (title string, ru Rules, pinned, excluded []int64, sort string, err error) {
	var raw []byte
	err = a.DB.QueryRow(r.Context(), `SELECT title,rules,pinned,excluded,sort FROM smart_playlists WHERE slug=$1`, slug).
		Scan(&title, &raw, &pinned, &excluded, &sort)
	if err == nil {
		json.Unmarshal(raw, &ru)
	}
	return
}

func (a *App) SmartGet(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	a.cached(w, r, 120e9, func() (any, int) {
		title, ru, pin, exc, sort, err := a.loadSmart(r, slug)
		if err != nil {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		items, err := a.smartQuery(r.Context(), ru, pin, exc, sort, 200)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		var total int64
		for _, it := range items {
			if d, ok := it["duration_sec"].(int32); ok {
				total += int64(d)
			}
		}
		return map[string]any{"title": title, "items": items, "total_duration_sec": total}, 200
	})
}

// RadioNext یک قطعه تصادفی از پلی‌لیست هوشمند برای رادیوی شخصی برمی‌گرداند.
func (a *App) RadioNext(w http.ResponseWriter, r *http.Request) {
	_, ru, pin, exc, _, err := a.loadSmart(r, r.URL.Query().Get("smart"))
	if err != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	items, err := a.smartQuery(r.Context(), ru, pin, exc, "random", 1)
	if err != nil || len(items) == 0 {
		httpErr(w, 404, "قطعه‌ای یافت نشد")
		return
	}
	writeJSON(w, 200, items[0])
}
