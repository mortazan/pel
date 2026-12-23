package app

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
)

type ArtistRef struct {
	Name string `json:"name"`
	Slug string `json:"slug"`
}

type Card struct {
	ID       int64      `json:"id"`
	Slug     string     `json:"slug"`
	Title    string     `json:"title"`
	Kind     string     `json:"kind"`
	CoverURL string     `json:"cover_url"`
	Duration int        `json:"duration_sec"`
	Views    int64      `json:"views"`
	Artist   *ArtistRef `json:"artist,omitempty"`
}

func (a *App) ListMedia(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 60*time.Second, func() (any, int) {
		q := r.URL.Query()
		limit := 24
		if n, err := strconv.Atoi(q.Get("limit")); err == nil && n > 0 && n <= 60 {
			limit = n
		}
		sql := `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,''),COALESCE(m.duration_sec,0),m.views,COALESCE(a.name,''),COALESCE(a.slug,'')
FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.status='published'`
		args := []any{}
		add := func(cond string, v any) {
			args = append(args, v)
			sql += fmt.Sprintf(" AND "+cond, len(args))
		}
		// نوع، مداح، دسته، هیئت، شاعر، سخنرانی، برچسب و سال شمسی
		filter := publicMediaFilter(q, &args)
		sql += filter
		// در مرتب‌سازی پربازدید، cursor شماره‌ی ردیف بعدی است
		popular, offset := q.Get("sort") == "popular", int64(0)
		// صفحه‌بندی شماره‌دار: با page، ردیف‌ها با OFFSET و همراه با تعداد کل برگردانده می‌شوند
		page := int64(0)
		if v, err := strconv.ParseInt(q.Get("page"), 10, 64); err == nil && v > 0 {
			page = min(v, 10000)
		}
		total := int64(-1)
		if page > 0 {
			cargs := append([]any{}, args...)
			if a.DB.QueryRow(r.Context(), `SELECT count(*) FROM media m WHERE m.status='published'`+filter, cargs...).Scan(&total) != nil {
				return map[string]string{"error": "خطای سرور"}, 500
			}
			offset = (page - 1) * int64(limit)
		} else if v, err := strconv.ParseInt(q.Get("cursor"), 10, 64); err == nil {
			if popular {
				offset = max(0, min(v, 100000))
			} else {
				add("m.id<$%d", v)
			}
		}
		args = append(args, limit+1)
		if popular {
			sql += fmt.Sprintf(" ORDER BY m.views DESC, m.id DESC LIMIT $%d OFFSET %d", len(args), offset)
		} else if page > 0 {
			sql += fmt.Sprintf(" ORDER BY m.id DESC LIMIT $%d OFFSET %d", len(args), offset)
		} else {
			sql += fmt.Sprintf(" ORDER BY m.id DESC LIMIT $%d", len(args))
		}
		rows, err := a.DB.Query(r.Context(), sql, args...)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		defer rows.Close()
		items := []Card{}
		for rows.Next() {
			var c Card
			var an, as string
			if rows.Scan(&c.ID, &c.Slug, &c.Title, &c.Kind, &c.CoverURL, &c.Duration, &c.Views, &an, &as) != nil {
				continue
			}
			if as != "" {
				c.Artist = &ArtistRef{Name: an, Slug: as}
			}
			items = append(items, c)
		}
		var next *int64
		if len(items) > limit {
			items = items[:limit]
			n := items[limit-1].ID
			if popular {
				n = offset + int64(limit)
			}
			next = &n
		}
		if page > 0 {
			pages := max(1, (total+int64(limit)-1)/int64(limit))
			return map[string]any{"items": items, "next_cursor": nil, "page": page, "pages": pages, "total": total, "per_page": limit}, 200
		}
		return map[string]any{"items": items, "next_cursor": next}, 200
	})
}

type CatRef struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Kind string `json:"kind"`
}

type Detail struct {
	Card
	Description string   `json:"description"`
	StreamURL   string   `json:"stream_url"`
	Categories  []CatRef `json:"categories"`
	Poet        *personRef `json:"poet,omitempty"`
	Hayat       *personRef `json:"hayat,omitempty"`
	Thumbs      *ThumbInfo `json:"thumbs,omitempty"`
	Sources     []MediaSource    `json:"sources"`
	Reels       []map[string]any `json:"reels"`
	Artists     []TermRef  `json:"artists"`
	Poets       []TermRef  `json:"poets"`
	Hayats      []TermRef  `json:"hayats"`
}

func (a *App) MediaDetail(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	a.cached(w, r, 300*time.Second, func() (any, int) {
		var d Detail
		var an, as, hls string
		err := a.DB.QueryRow(r.Context(), `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,''),COALESCE(m.duration_sec,0),m.views,
COALESCE(m.description,''),COALESCE(m.hls_path,''),COALESCE(a.name,''),COALESCE(a.slug,'')
FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.slug=$1 AND m.status='published'`, slug).
			Scan(&d.ID, &d.Slug, &d.Title, &d.Kind, &d.CoverURL, &d.Duration, &d.Views, &d.Description, &hls, &an, &as)
		if err != nil {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		if as != "" {
			d.Artist = &ArtistRef{Name: an, Slug: as}
		}
		if hls != "" {
			d.StreamURL = a.Cfg.MediaBaseURL + "/" + hls
		}
		d.Categories = []CatRef{}
		rows, err := a.DB.Query(r.Context(), `SELECT c.slug,c.name,c.kind FROM categories c JOIN media_categories mc ON mc.category_id=c.id WHERE mc.media_id=$1`, d.ID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var c CatRef
				if rows.Scan(&c.Slug, &c.Name, &c.Kind) == nil {
					d.Categories = append(d.Categories, c)
				}
			}
		}
		d.Poet = a.poetOf(r.Context(), d.ID)
		d.Artists, d.Poets, d.Hayats = a.mediaArtists(r.Context(), d.ID), a.mediaPoets(r.Context(), d.ID), a.mediaHayats(r.Context(), d.ID)
		d.Hayat = a.hayatOf(r.Context(), d.ID)
		d.Sources, d.Reels = a.mediaSources(r.Context(), d.ID), a.mediaReels(r.Context(), d.ID)
		if d.Kind == "video" {
			d.Thumbs = a.thumbsOf(r.Context(), d.ID, d.Slug)
		}
		return d, 200
	})
}

func (a *App) Categories(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 600*time.Second, func() (any, int) {
		rows, err := a.DB.Query(r.Context(), `SELECT id,slug,name,kind,COALESCE(parent_id,0),image_url,COALESCE(hijri_month,0),COALESCE(hijri_day,0) FROM categories ORDER BY name`)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			var id, pid int64
			var hm, hd int
			var slug, name, kind, img string
			if rows.Scan(&id, &slug, &name, &kind, &pid, &img, &hm, &hd) == nil {
				out = append(out, map[string]any{"id": id, "slug": slug, "name": name, "kind": kind, "parent_id": pid, "image_url": img, "hijri_month": hm, "hijri_day": hd})
			}
		}
		return out, 200
	})
}

func (a *App) Artists(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 600*time.Second, func() (any, int) {
		rows, err := a.DB.Query(r.Context(), `SELECT id,slug,name,COALESCE(avatar_url,''),role FROM artists ORDER BY name`)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			var id int64
			var slug, name, av, role string
			if rows.Scan(&id, &slug, &name, &av, &role) == nil {
				out = append(out, map[string]any{"id": id, "slug": slug, "name": name, "avatar_url": av, "role": role})
			}
		}
		return out, 200
	})
}

var meiliClient = &http.Client{Timeout: 3 * time.Second}

