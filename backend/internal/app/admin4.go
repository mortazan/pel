package app

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

var mediaStatuses = map[string]bool{"uploaded": true, "processing": true, "draft": true, "published": true, "failed": true}

func (a *App) AdminMediaList(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	sql := `SELECT m.id,m.slug,m.title,m.kind,m.status,m.views,COALESCE(a.name,'') AS artist,m.created_at,COALESCE(m.duration_sec,0) AS duration_sec,COALESCE(m.cover_url,'') AS cover_url
FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE true`
	args := []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		sql += fmt.Sprintf(" AND "+cond, len(args))
	}
	if v := q.Get("status"); mediaStatuses[v] {
		add("m.status=$%d", v)
	}
	if v := q.Get("kind"); v == "audio" || v == "video" {
		add("m.kind=$%d", v)
	}
	if v := strings.TrimSpace(q.Get("q")); v != "" {
		add("m.title ILIKE $%d", "%"+v+"%")
	}
	if v, err := strconv.ParseInt(q.Get("cursor"), 10, 64); err == nil {
		add("m.id<$%d", v)
	}
	sql += " ORDER BY m.id DESC LIMIT 50"
	a.respondRows(w, r, sql, args...)
}

func (a *App) AdminMediaGet(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	rows, err := a.rowsJSON(r.Context(), `SELECT m.id,m.slug,m.title,COALESCE(m.description,'') AS description,m.kind,m.status,COALESCE(m.cover_url,'') AS cover_url,
COALESCE(m.hls_path,'') AS hls_path,COALESCE(m.duration_sec,0) AS duration_sec,m.downloadable,m.views,COALESCE(a.slug,'') AS artist_slug,
COALESCE((SELECT slug FROM hayats WHERE id=m.hayat_id),'') AS hayat_slug,(m.thumbs IS NOT NULL) AS has_thumbs,
m.comments_locked,m.rating_count,COALESCE(m.year_sh,0) AS year_sh,COALESCE(m.year_hq,0) AS year_hq,`+yearShSQL+` AS year_auto,CASE WHEN m.rating_count>0 THEN round(m.rating_sum::numeric/m.rating_count,2) ELSE 0 END AS rating_avg
FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.id=$1`, id)
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	out := rows[0]
	out["terms"] = a.adminTerms(r.Context(), id)
	// نشانی پخش برای پیش‌نمایش در پنل (آثار پیش‌نویس از مسیر عمومی پخش نمی‌شوند)
	if h, _ := out["hls_path"].(string); h != "" {
		out["stream_url"] = a.Cfg.MediaBaseURL + "/" + h
	}
	if cats, err := a.rowsJSON(r.Context(), `SELECT c.slug FROM categories c JOIN media_categories mc ON mc.category_id=c.id WHERE mc.media_id=$1`, id); err == nil {
		slugs := []string{}
		for _, c := range cats {
			slugs = append(slugs, fmt.Sprint(c["slug"]))
		}
		out["category_slugs"] = slugs
	}
	out["credits"], _ = a.rowsJSON(r.Context(), `SELECT role,name FROM media_credits WHERE media_id=$1 ORDER BY position,id`, id)
	if ly, err := a.rowsJSON(r.Context(), `SELECT COALESCE(poet,'') AS poet,plain,lrc,needs_review FROM lyrics WHERE media_id=$1`, id); err == nil && len(ly) > 0 {
		out["lyrics"] = ly[0]
	}
	if t, err := a.rowsJSON(r.Context(), `SELECT tags FROM audio_tags WHERE media_id=$1`, id); err == nil && len(t) > 0 {
		out["tags"] = t[0]["tags"]
	}
	out["covers"], _ = a.rowsJSON(r.Context(), `SELECT id,kind,url,active FROM media_covers WHERE media_id=$1 ORDER BY id DESC`, id)
	writeJSON(w, 200, out)
}

func (a *App) meiliDelete(id int64) {
	req, _ := http.NewRequest("DELETE", fmt.Sprintf("%s/indexes/media/documents/%d", a.Cfg.MeiliURL, id), nil)
	if a.Cfg.MeiliKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.MeiliKey)
	}
	if resp, err := meiliClient.Do(req); err == nil {
		resp.Body.Close()
	}
}

func (a *App) AdminUnpublish(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	tag, _ := a.DB.Exec(r.Context(), `UPDATE media SET status='draft' WHERE id=$1 AND status='published'`, id)
	if tag.RowsAffected() == 0 {
		httpErr(w, 400, "اثر منتشرشده نیست")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE reels SET status='draft' WHERE id IN (SELECT reel_id FROM media_files WHERE media_id=$1)`, id)
	go a.meiliDelete(id)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// AdminDeleteMedia اثر و فایل‌های مرتبط را حذف می‌کند (غیرقابل بازگشت).
func (a *App) AdminDeleteMedia(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var slug, src string
	if a.DB.QueryRow(r.Context(), `SELECT slug,COALESCE(source_path,'') FROM media WHERE id=$1`, id).Scan(&slug, &src) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	// فایل‌های جانبی (منبع، HLS و ریلز) پیش از حذف خود اثر پاک می‌شوند
	if rows, err := a.DB.Query(r.Context(), `SELECT id FROM media_files WHERE media_id=$1`, id); err == nil {
		var ids []int64
		for rows.Next() {
			var f int64
			if rows.Scan(&f) == nil {
				ids = append(ids, f)
			}
		}
		rows.Close()
		for _, f := range ids {
			a.removeFile(r.Context(), f)
		}
	}
	if _, err := a.DB.Exec(r.Context(), `DELETE FROM media WHERE id=$1`, id); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	root, _ := filepath.Abs(a.Cfg.MediaRoot)
	if abs, _ := filepath.Abs(src); src != "" && strings.HasPrefix(abs, root+string(os.PathSeparator)) {
		os.Remove(abs)
	}
	os.RemoveAll(filepath.Join(a.Cfg.MediaRoot, "hls", filepath.Base(slug)))
	a.dropTaggedCache(slug)
	go a.meiliDelete(id)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminComments(w http.ResponseWriter, r *http.Request) {
	st := r.URL.Query().Get("status")
	if st != "approved" && st != "rejected" {
		st = "pending"
	}
	a.respondRows(w, r, `SELECT c.id,c.parent_id,c.body,c.status,c.pinned,c.created_at,c.edited_at,COALESCE(c.flag,'') AS flag,c.user_id,
m.slug AS media_slug,m.title AS media_title,u.email,COALESCE(u.comment_ban_until > now(), false) AS banned,
(SELECT count(*) FROM reports rp WHERE rp.target_type='comment' AND rp.target_id=c.id) AS reports
FROM comments c JOIN media m ON m.id=c.media_id JOIN users u ON u.id=c.user_id WHERE c.status=$1
ORDER BY (SELECT count(*) FROM reports rp WHERE rp.target_type='comment' AND rp.target_id=c.id) DESC, c.id DESC LIMIT 100`, st)
}

func (a *App) AdminReports(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT r.id,r.target_type,r.target_id,COALESCE(r.reason,'') AS reason,r.created_at,COALESCE(u.email,'') AS email
FROM reports r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.id DESC LIMIT 100`)
}

func (a *App) DeleteReport(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM reports WHERE id=$1`, pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) UpdateArtist(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name   string  `json:"name"`
		Slug   string  `json:"slug"`
		Bio    string  `json:"bio"`
		Role   string  `json:"role"`
		Avatar *string `json:"avatar_url"`
	}
	if !decode(r, &in) || in.Name == "" || in.Slug == "" || (in.Avatar != nil && *in.Avatar != "" && !safeLink(*in.Avatar)) {
		httpErr(w, 400, "name و slug لازم است")
		return
	}
	if _, err := a.DB.Exec(r.Context(), `UPDATE artists SET name=$2,slug=$3,bio=COALESCE(NULLIF($4,''),bio),role=CASE WHEN $5 IN ('madah','sokhanran') THEN $5 ELSE role END,avatar_url=COALESCE($6,avatar_url) WHERE id=$1`, pid(r, "id"), in.Name, in.Slug, in.Bio, in.Role, in.Avatar); err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	go a.reindexWhere("m.id IN (SELECT media_id FROM media_artists WHERE artist_id=$1)", pid(r, "id"))
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DeleteArtist(w http.ResponseWriter, r *http.Request) {
	ids := a.mediaIDs(r.Context(), `SELECT media_id FROM media_artists WHERE artist_id=$1`, pid(r, "id"))
	a.DB.Exec(r.Context(), `UPDATE media SET artist_id=NULL WHERE artist_id=$1`, pid(r, "id"))
	a.DB.Exec(r.Context(), `DELETE FROM artists WHERE id=$1`, pid(r, "id"))
	a.DB.Exec(r.Context(), primarySQL, ids)
	go a.reindexWhere("m.id = ANY($1)", ids)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) UpdateCategory(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name     string  `json:"name"`
		Slug     string  `json:"slug"`
		Kind     string  `json:"kind"`
		ParentID *int64  `json:"parent_id"`
		Image    *string `json:"image_url"`
		Month    *int    `json:"hijri_month"`
		Day      *int    `json:"hijri_day"`
	}
	if !decode(r, &in) || in.Name == "" || in.Slug == "" || (in.Image != nil && *in.Image != "" && !safeLink(*in.Image)) || !validHijri(in.Month, in.Day) {
		httpErr(w, 400, "name و slug لازم است")
		return
	}
	if in.ParentID != nil && *in.ParentID == pid(r, "id") {
		httpErr(w, 400, "دسته نمی‌تواند والد خودش باشد")
		return
	}
	if _, err := a.DB.Exec(r.Context(), `UPDATE categories SET name=$2,slug=$3,kind=COALESCE(NULLIF($4,''),kind),parent_id=$5,image_url=COALESCE($6,image_url),
hijri_month=CASE WHEN $7::int IS NULL THEN hijri_month ELSE NULLIF($7::int,0) END,
hijri_day=CASE WHEN $8::int IS NULL THEN hijri_day ELSE NULLIF($8::int,0) END WHERE id=$1`,
		pid(r, "id"), in.Name, in.Slug, in.Kind, in.ParentID, in.Image, in.Month, in.Day); err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	go a.reindexWhere("m.id IN (SELECT media_id FROM media_categories WHERE category_id=$1)", pid(r, "id"))
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DeleteCategory(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `UPDATE categories SET parent_id=NULL WHERE parent_id=$1`, pid(r, "id"))
	a.DB.Exec(r.Context(), `DELETE FROM categories WHERE id=$1`, pid(r, "id"))
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminUsers(w http.ResponseWriter, r *http.Request) {
	q := "%" + strings.TrimSpace(r.URL.Query().Get("q")) + "%"
	a.respondRows(w, r, `SELECT id,email,COALESCE(phone,'') AS phone,role,created_at FROM users
WHERE email ILIKE $1 OR COALESCE(phone,'') ILIKE $1 ORDER BY id DESC LIMIT 50`, q)
}

func (a *App) SetUserRole(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Role string `json:"role"`
	}
	if !decode(r, &in) || (in.Role != "user" && in.Role != "admin") {
		httpErr(w, 400, "role باید user یا admin باشد")
		return
	}
	if pid(r, "id") == uid(r) {
		httpErr(w, 400, "نقش حساب خودتان را نمی‌توانید تغییر دهید")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE users SET role=$2 WHERE id=$1`, pid(r, "id"), in.Role)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminReels(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT r.id,r.slug,r.status,COALESCE(r.caption,'') AS caption,r.path,COALESCE(r.path_sd,'') AS path_sd,COALESCE(r.cover_url,'') AS cover_url,
COALESCE(r.duration_sec,0) AS duration_sec,r.views,m.title AS media_title,m.slug AS media_slug,r.created_at,r.published_at,
(SELECT count(*) FROM likes l WHERE l.target_type='reel' AND l.target_id=r.id) AS likes
FROM reels r JOIN media m ON m.id=r.media_id ORDER BY r.id DESC LIMIT 100`)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.reelURLs(rows)
	writeJSON(w, 200, rows)
}

func (a *App) AdminChannels(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT slug,name,kind,status,play_id,stream_key,COALESCE(title_now,'') AS title_now,COALESCE(next_title,'') AS next_title,COALESCE(announcement,'') AS announcement
FROM channels ORDER BY id DESC`)
}
