package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

const cardCols = `m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,COALESCE(a.name,'') AS artist,COALESCE(a.slug,'') AS artist_slug`

func (a *App) rowsJSON(ctx context.Context, sql string, args ...any) ([]map[string]any, error) {
	rows, err := a.DB.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	fds := rows.FieldDescriptions()
	out := []map[string]any{}
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			return nil, err
		}
		m := make(map[string]any, len(fds))
		for i, fd := range fds {
			m[fd.Name] = vals[i]
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (a *App) respondRows(w http.ResponseWriter, r *http.Request, sql string, args ...any) {
	rows, err := a.rowsJSON(r.Context(), sql, args...)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, rows)
}

func decode(r *http.Request, v any) bool { return json.NewDecoder(r.Body).Decode(v) == nil }

func pid(r *http.Request, name string) int64 {
	n, _ := strconv.ParseInt(chi.URLParam(r, name), 10, 64)
	return n
}

func randHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func (a *App) mediaIDBySlug(ctx context.Context, slug string) (int64, bool) {
	var id int64
	err := a.DB.QueryRow(ctx, `SELECT id FROM media WHERE slug=$1 AND status='published'`, slug).Scan(&id)
	return id, err == nil
}


func isoDuration(sec int) string {
	return fmt.Sprintf("PT%dH%dM%dS", sec/3600, (sec%3600)/60, sec%60)
}

func chiParam(r *http.Request, name string) string { return chi.URLParam(r, name) }
