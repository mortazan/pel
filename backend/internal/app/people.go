package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/go-chi/chi/v5"
)

const peoplePage = 24

type personRef struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
}

// baseSlug نشانی خوانا و بدون پسوند تصادفی می‌سازد (حروف فارسی حفظ می‌شود).
func baseSlug(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(strings.TrimSpace(normFA(s))) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			dash = false
		} else if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		out = "x-" + randHex(3)
	}
	return out
}

// mediaPage فهرست صفحه‌بندی‌شده آثار منتشرشده را با شرط داده‌شده (cond با $1 به‌عنوان شناسه) برمی‌گرداند.
func (a *App) mediaPage(ctx context.Context, from, cond string, id int64, cursor int64) ([]map[string]any, *int64, int, error) {
	var total int
	if err := a.DB.QueryRow(ctx, `SELECT count(*) FROM `+from+` WHERE `+cond+` AND m.status='published'`, id).Scan(&total); err != nil {
		return nil, nil, 0, err
	}
	args := []any{id}
	sql := `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug FROM ` + from + ` LEFT JOIN artists ar ON ar.id=m.artist_id
WHERE ` + cond + ` AND m.status='published'`
	if cursor > 0 {
		args = append(args, cursor)
		sql += " AND m.id < $2"
	}
	args = append(args, peoplePage+1)
	sql += fmt.Sprintf(" ORDER BY m.id DESC LIMIT $%d", len(args))
	rows, err := a.rowsJSON(ctx, sql, args...)
	if err != nil {
		return nil, nil, 0, err
	}
	var next *int64
	if len(rows) > peoplePage {
		rows = rows[:peoplePage]
		n, _ := rows[peoplePage-1]["id"].(int64)
		next = &n
	}
	return rows, next, total, nil
}

func cursorParam(r *http.Request) int64 {
	n, _ := strconv.ParseInt(r.URL.Query().Get("cursor"), 10, 64)
	return n
}

// ---------- شاعران ----------

func (a *App) Poets(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 600*time.Second, func() (any, int) {
		rows, err := a.rowsJSON(r.Context(), `SELECT p.id,p.slug,p.name,COALESCE(p.avatar_url,'') AS avatar_url,COALESCE(p.era,'') AS era,
(SELECT count(*) FROM media m JOIN media_poets x ON x.media_id=m.id WHERE x.poet_id=p.id AND m.status='published') AS works
FROM poets p ORDER BY p.name`)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return rows, 200
	})
}

func (a *App) PoetGet(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	a.cached(w, r, 120*time.Second, func() (any, int) {
		ctx := r.Context()
		ps, err := a.rowsJSON(ctx, `SELECT id,slug,name,COALESCE(bio,'') AS bio,COALESCE(avatar_url,'') AS avatar_url,COALESCE(era,'') AS era,
COALESCE(born_year,0) AS born_year,COALESCE(died_year,0) AS died_year FROM poets WHERE slug=$1`, slug)
		if err != nil || len(ps) == 0 {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		id, _ := ps[0]["id"].(int64)
		items, next, total, err := a.mediaPage(ctx, "media_poets x JOIN media m ON m.id=x.media_id", "x.poet_id=$1", id, cursorParam(r))
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		artists, _ := a.rowsJSON(ctx, `SELECT ar.slug,ar.name,count(*) AS n FROM media_poets x JOIN media m ON m.id=x.media_id JOIN media_artists ma ON ma.media_id=m.id JOIN artists ar ON ar.id=ma.artist_id
WHERE x.poet_id=$1 AND m.status='published' GROUP BY ar.id ORDER BY n DESC LIMIT 8`, id)
		return map[string]any{"poet": ps[0], "items": items, "next_cursor": next, "total": total, "artists": artists}, 200
	})
}

// ---------- هیئت‌ها ----------

func (a *App) Hayats(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 600*time.Second, func() (any, int) {
		rows, err := a.rowsJSON(r.Context(), `SELECT h.id,h.slug,h.name,COALESCE(h.city,'') AS city,COALESCE(h.avatar_url,'') AS avatar_url,
(SELECT count(*) FROM media m JOIN media_hayats x ON x.media_id=m.id WHERE x.hayat_id=h.id AND m.status='published') AS works FROM hayats h ORDER BY h.name`)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return rows, 200
	})
}

func (a *App) HayatGet(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	a.cached(w, r, 120*time.Second, func() (any, int) {
		ctx := r.Context()
		hs, err := a.rowsJSON(ctx, `SELECT id,slug,name,COALESCE(city,'') AS city,COALESCE(description,'') AS description,COALESCE(avatar_url,'') AS avatar_url,
COALESCE(cover_url,'') AS cover_url,COALESCE(schedule,'') AS schedule,COALESCE(address,'') AS address,links FROM hayats WHERE slug=$1`, slug)
		if err != nil || len(hs) == 0 {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		id, _ := hs[0]["id"].(int64)
		items, next, total, err := a.mediaPage(ctx, "media_hayats x JOIN media m ON m.id=x.media_id", "x.hayat_id=$1", id, cursorParam(r))
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		artists, _ := a.rowsJSON(ctx, `SELECT ar.slug,ar.name,count(*) AS n FROM media_hayats x JOIN media m ON m.id=x.media_id JOIN media_artists ma ON ma.media_id=m.id JOIN artists ar ON ar.id=ma.artist_id
WHERE x.hayat_id=$1 AND m.status='published' GROUP BY ar.id ORDER BY n DESC LIMIT 8`, id)
		return map[string]any{"hayat": hs[0], "items": items, "next_cursor": next, "total": total, "artists": artists}, 200
	})
}

// MyFollows فهرست سبک دنبال‌شده‌های کاربر.
func (a *App) MyFollows(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	a.respondRows(w, r, `SELECT target_type,target_id FROM follows WHERE user_id=$1`, uid(r))
}

// poetOf و hayatOf برای نمایش در صفحه اثر.
func (a *App) poetOf(ctx context.Context, mediaID int64) *personRef {
	var p personRef
	if a.DB.QueryRow(ctx, `SELECT p.slug,p.name FROM lyrics l JOIN poets p ON p.id=l.poet_id WHERE l.media_id=$1`, mediaID).Scan(&p.Slug, &p.Name) != nil {
		return nil
	}
	return &p
}

func (a *App) hayatOf(ctx context.Context, mediaID int64) *personRef {
	var p personRef
	if a.DB.QueryRow(ctx, `SELECT h.slug,h.name FROM media m JOIN hayats h ON h.id=m.hayat_id WHERE m.id=$1`, mediaID).Scan(&p.Slug, &p.Name) != nil {
		return nil
	}
	return &p
}

func (a *App) linkPoet(ctx context.Context, mediaID int64, name string) {
	// اگر مدیر در «دسته‌بندی اثر» شاعر انتخاب کرده، همان معتبر است
	tag, err := a.DB.Exec(ctx, `UPDATE lyrics SET poet_id=(SELECT poet_id FROM media_poets WHERE media_id=$1 ORDER BY position LIMIT 1)
WHERE media_id=$1 AND EXISTS (SELECT 1 FROM media_poets WHERE media_id=$1)`, mediaID)
	if err != nil || tag.RowsAffected() > 0 {
		return
	}
	a.DB.Exec(ctx, `UPDATE lyrics SET poet_id=(SELECT id FROM poets WHERE name_norm=$2) WHERE media_id=$1`, mediaID, normFA(name))
	a.DB.Exec(ctx, syncPoetsSQL)
}

const syncPoetsSQL = `INSERT INTO media_poets(media_id,poet_id) SELECT media_id,poet_id FROM lyrics l WHERE poet_id IS NOT NULL
AND NOT EXISTS (SELECT 1 FROM media_poets x WHERE x.media_id=l.media_id) ON CONFLICT DO NOTHING`

// ---------- مدیریت ----------

type poetIn struct {
	Name      string `json:"name"`
	Slug      string `json:"slug"`
	Bio       string `json:"bio"`
	AvatarURL string `json:"avatar_url"`
	Era       string `json:"era"`
	BornYear  int    `json:"born_year"`
	DiedYear  int    `json:"died_year"`
}

func httpURL(s string) bool {
	return strings.HasPrefix(s, "https://") || strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "/")
}

func (p *poetIn) ok() bool {
	p.Name, p.Slug = strings.TrimSpace(p.Name), strings.TrimSpace(p.Slug)
	if p.Name == "" || len(p.Name) > 120 || (p.AvatarURL != "" && !httpURL(p.AvatarURL)) {
		return false
	}
	if p.Slug == "" {
		p.Slug = baseSlug(p.Name)
	} else {
		p.Slug = baseSlug(p.Slug)
	}
	return true
}

func (a *App) AdminPoets(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,slug,name,COALESCE(bio,'') AS bio,COALESCE(avatar_url,'') AS avatar_url,COALESCE(era,'') AS era,COALESCE(born_year,0) AS born_year,COALESCE(died_year,0) AS died_year,
(SELECT count(*) FROM media_poets x WHERE x.poet_id=poets.id) AS works FROM poets ORDER BY name`)
}

func (a *App) CreatePoet(w http.ResponseWriter, r *http.Request) {
	var in poetIn
	if !decode(r, &in) || !in.ok() {
		httpErr(w, 400, "نام (و آدرس تصویر معتبر) لازم است")
		return
	}
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO poets(slug,name,name_norm,bio,avatar_url,era,born_year,died_year) VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,0),NULLIF($8,0)) RETURNING id`,
		in.Slug, in.Name, normFA(in.Name), in.Bio, in.AvatarURL, in.Era, in.BornYear, in.DiedYear).Scan(&id)
	if err != nil {
		httpErr(w, 409, "این شاعر یا نشانی قبلاً ثبت شده است")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE lyrics SET poet_id=$1 WHERE poet_id IS NULL AND poet=$2`, id, in.Name)
	a.DB.Exec(r.Context(), syncPoetsSQL)
	a.invalidateLists(r)
	go a.runReindex()
	writeJSON(w, 200, map[string]any{"id": id, "slug": in.Slug})
}

func (a *App) UpdatePoet(w http.ResponseWriter, r *http.Request) {
	var in poetIn
	if !decode(r, &in) || !in.ok() {
		httpErr(w, 400, "نام (و آدرس تصویر معتبر) لازم است")
		return
	}
	_, err := a.DB.Exec(r.Context(), `UPDATE poets SET slug=$2,name=$3,name_norm=$4,bio=$5,avatar_url=$6,era=$7,born_year=NULLIF($8,0),died_year=NULLIF($9,0) WHERE id=$1`,
		pid(r, "id"), in.Slug, in.Name, normFA(in.Name), in.Bio, in.AvatarURL, in.Era, in.BornYear, in.DiedYear)
	if err != nil {
		httpErr(w, 409, "نشانی یا نام تکراری است")
		return
	}
	a.invalidateLists(r)
	go a.reindexWhere("m.id IN (SELECT media_id FROM media_poets WHERE poet_id=$1)", pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DeletePoet(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var ids []int64
	if rows, err := a.DB.Query(r.Context(), `SELECT media_id FROM media_poets WHERE poet_id=$1`, id); err == nil {
		for rows.Next() {
			var m int64
			if rows.Scan(&m) == nil {
				ids = append(ids, m)
			}
		}
		rows.Close()
	}
	a.DB.Exec(r.Context(), `DELETE FROM poets WHERE id=$1`, id)
	a.invalidateLists(r)
	go func() {
		for _, m := range ids {
			a.indexOne(m)
		}
	}()
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ImportPoets از نام‌های شاعر در متن‌ها، شاعر می‌سازد و متن‌ها را به آن‌ها وصل می‌کند.
func (a *App) ImportPoets(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := a.DB.Query(ctx, `SELECT DISTINCT poet FROM lyrics WHERE poet_id IS NULL AND COALESCE(poet,'')<>''`)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var names []string
	for rows.Next() {
		var n string
		if rows.Scan(&n) == nil {
			names = append(names, n)
		}
	}
	rows.Close()
	created, linked := 0, 0
	for _, raw := range names {
		name := strings.TrimSpace(raw)
		nn := normFA(name)
		if nn == "" || len(name) > 120 {
			continue
		}
		var id int64
		if a.DB.QueryRow(ctx, `SELECT id FROM poets WHERE name_norm=$1`, nn).Scan(&id) != nil {
			slug := baseSlug(name)
			for try := 0; try < 4; try++ {
				if try > 0 {
					slug = baseSlug(name) + "-" + randHex(2)
				}
				if a.DB.QueryRow(ctx, `INSERT INTO poets(slug,name,name_norm) VALUES($1,$2,$3) RETURNING id`, slug, name, nn).Scan(&id) == nil {
					created++
					break
				}
			}
			if id == 0 {
				continue
			}
		}
		tag, _ := a.DB.Exec(ctx, `UPDATE lyrics SET poet_id=$1 WHERE poet_id IS NULL AND poet=$2`, id, raw)
		a.DB.Exec(ctx, syncPoetsSQL)
		linked += int(tag.RowsAffected())
	}
	a.invalidateLists(r)
	if linked > 0 {
		go a.runReindex()
	}
	writeJSON(w, 200, map[string]int{"created": created, "linked": linked})
}

var hayatLinkKeys = []string{"telegram", "instagram", "eitaa", "bale", "rubika", "aparat", "youtube", "website"}

type hayatIn struct {
	Name        string            `json:"name"`
	Slug        string            `json:"slug"`
	City        string            `json:"city"`
	Description string            `json:"description"`
	AvatarURL   string            `json:"avatar_url"`
	CoverURL    string            `json:"cover_url"`
	Schedule    string            `json:"schedule"`
	Address     string            `json:"address"`
	Links       map[string]string `json:"links"`
}

// ok ورودی را اعتبارسنجی و پاک‌سازی می‌کند: فقط کلیدهای مجاز و نشانی‌های http/https در پیوندها.
func (h *hayatIn) ok() (string, bool) {
	h.Name, h.Slug = strings.TrimSpace(h.Name), strings.TrimSpace(h.Slug)
	if h.Name == "" || len(h.Name) > 120 || (h.AvatarURL != "" && !httpURL(h.AvatarURL)) || (h.CoverURL != "" && !httpURL(h.CoverURL)) {
		return "", false
	}
	if h.Slug == "" {
		h.Slug = baseSlug(h.Name)
	} else {
		h.Slug = baseSlug(h.Slug)
	}
	clean := map[string]string{}
	for _, k := range hayatLinkKeys {
		if v := strings.TrimSpace(h.Links[k]); v != "" {
			if !(strings.HasPrefix(v, "https://") || strings.HasPrefix(v, "http://")) {
				return "", false
			}
			clean[k] = v
		}
	}
	if ph := strings.TrimSpace(h.Links["phone"]); ph != "" {
		digits := strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' || r == '+' {
				return r
			}
			return -1
		}, ph)
		if len(digits) >= 5 && len(digits) <= 16 {
			clean["phone"] = digits
		}
	}
	b, _ := json.Marshal(clean)
	return string(b), true
}

func (a *App) AdminHayats(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,slug,name,COALESCE(city,'') AS city,COALESCE(description,'') AS description,COALESCE(avatar_url,'') AS avatar_url,COALESCE(cover_url,'') AS cover_url,
COALESCE(schedule,'') AS schedule,COALESCE(address,'') AS address,links,(SELECT count(*) FROM media_hayats x WHERE x.hayat_id=hayats.id) AS works FROM hayats ORDER BY name`)
}

func (a *App) CreateHayat(w http.ResponseWriter, r *http.Request) {
	var in hayatIn
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	links, ok := in.ok()
	if !ok {
		httpErr(w, 400, "نام لازم است و پیوندها باید با http:// یا https:// شروع شوند")
		return
	}
	var id int64
	if err := a.DB.QueryRow(r.Context(), `INSERT INTO hayats(slug,name,city,description,avatar_url,cover_url,schedule,address,links) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING id`,
		in.Slug, in.Name, in.City, in.Description, in.AvatarURL, in.CoverURL, in.Schedule, in.Address, links).Scan(&id); err != nil {
		httpErr(w, 409, "این نشانی قبلاً ثبت شده است")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]any{"id": id, "slug": in.Slug})
}

func (a *App) UpdateHayat(w http.ResponseWriter, r *http.Request) {
	var in hayatIn
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	links, ok := in.ok()
	if !ok {
		httpErr(w, 400, "نام لازم است و پیوندها باید با http:// یا https:// شروع شوند")
		return
	}
	if _, err := a.DB.Exec(r.Context(), `UPDATE hayats SET slug=$2,name=$3,city=$4,description=$5,avatar_url=$6,cover_url=$7,schedule=$8,address=$9,links=$10::jsonb WHERE id=$1`,
		pid(r, "id"), in.Slug, in.Name, in.City, in.Description, in.AvatarURL, in.CoverURL, in.Schedule, in.Address, links); err != nil {
		httpErr(w, 409, "نشانی تکراری است")
		return
	}
	a.invalidateLists(r)
	go a.reindexWhere("m.id IN (SELECT media_id FROM media_hayats WHERE hayat_id=$1)", pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DeleteHayat(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var ids []int64
	if rows, err := a.DB.Query(r.Context(), `SELECT media_id FROM media_hayats WHERE hayat_id=$1`, id); err == nil {
		for rows.Next() {
			var m int64
			if rows.Scan(&m) == nil {
				ids = append(ids, m)
			}
		}
		rows.Close()
	}
	a.DB.Exec(r.Context(), `DELETE FROM hayats WHERE id=$1`, id)
	a.DB.Exec(r.Context(), primarySQL, ids)
	a.invalidateLists(r)
	go func() {
		for _, m := range ids {
			a.indexOne(m)
		}
	}()
	writeJSON(w, 200, map[string]bool{"ok": true})
}
