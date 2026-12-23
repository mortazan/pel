package app

// فایل‌های چندگانه یک اثر (صوت، ویدئو و ریلز؛ هر کدام تدوین‌شده یا اصلی) و لیست‌های پخش مدیر.
import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
)

const Schema21 = `
ALTER TABLE media ADD COLUMN IF NOT EXISTS variant TEXT NOT NULL DEFAULT 'edited';
CREATE TABLE IF NOT EXISTS media_files (
  id BIGSERIAL PRIMARY KEY,
  media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('audio','video','reel')),
  variant TEXT NOT NULL DEFAULT 'edited' CHECK (variant IN ('edited','original')),
  status TEXT NOT NULL DEFAULT 'uploaded',
  source_path TEXT, hls_path TEXT, cover_url TEXT, duration_sec INT,
  reel_id BIGINT REFERENCES reels(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (media_id, role, variant)
);
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS curated BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS cover_style TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS ix_playlists_curated ON playlists(sort_order, id DESC) WHERE curated;
`

type MediaSource struct {
	Role      string `json:"role"`
	Variant   string `json:"variant"`
	StreamURL string `json:"stream_url"`
	Duration  int    `json:"duration_sec"`
	Cover     string `json:"cover_url,omitempty"`
}

// mediaSources فایل اصلی و فایل‌های آماده‌ی دیگر همان اثر
func (a *App) mediaSources(ctx context.Context, id int64) []MediaSource {
	out := []MediaSource{}
	rows, err := a.DB.Query(ctx, `SELECT kind,variant,hls_path,COALESCE(duration_sec,0),'' FROM media WHERE id=$1 AND COALESCE(hls_path,'')<>''
UNION ALL (SELECT role,variant,hls_path,COALESCE(duration_sec,0),COALESCE(cover_url,'') FROM media_files WHERE media_id=$1 AND role<>'reel' AND status='ready' AND COALESCE(hls_path,'')<>'' ORDER BY role,variant)`, id)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var s MediaSource
		var hls string
		if rows.Scan(&s.Role, &s.Variant, &hls, &s.Duration, &s.Cover) == nil {
			s.StreamURL = a.Cfg.MediaBaseURL + "/" + hls
			out = append(out, s)
		}
	}
	return out
}

func (a *App) mediaReels(ctx context.Context, id int64) []map[string]any {
	rows, err := a.rowsJSON(ctx, `SELECT slug,COALESCE(caption,'') AS caption,path,COALESCE(path_sd,'') AS path_sd,COALESCE(cover_url,'') AS cover_url,
COALESCE(duration_sec,0) AS duration_sec FROM reels WHERE media_id=$1 AND status='published' ORDER BY id DESC LIMIT 12`, id)
	if err != nil {
		return []map[string]any{}
	}
	a.reelURLs(rows)
	return rows
}

var fileRoles = map[string]bool{"audio": true, "video": true, "reel": true}
var fileVariants = map[string]bool{"edited": true, "original": true}

func (a *App) AdminMediaFiles(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var kind, variant, status, hls string
	if a.DB.QueryRow(r.Context(), `SELECT kind,variant,status,COALESCE(hls_path,'') FROM media WHERE id=$1`, id).Scan(&kind, &variant, &status, &hls) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	files, err := a.rowsJSON(r.Context(), `SELECT id,role,variant,status,COALESCE(hls_path,'') AS hls_path,COALESCE(duration_sec,0) AS duration_sec FROM media_files WHERE media_id=$1 ORDER BY id`, id)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	for _, f := range files {
		if h, _ := f["hls_path"].(string); h != "" {
			f["stream_url"] = a.Cfg.MediaBaseURL + "/" + h
		}
		delete(f, "hls_path")
	}
	main := map[string]any{"role": kind, "variant": variant, "status": status}
	if hls != "" {
		main["stream_url"] = a.Cfg.MediaBaseURL + "/" + hls
	}
	writeJSON(w, 200, map[string]any{"main": main, "files": files})
}

// removeFile ردیف یک فایل جانبی و همه خروجی‌هایش را پاک می‌کند
func (a *App) removeFile(ctx context.Context, fileID int64) {
	var src, hls string
	var reel *int64
	if a.DB.QueryRow(ctx, `DELETE FROM media_files WHERE id=$1 RETURNING COALESCE(source_path,''),COALESCE(hls_path,''),reel_id`, fileID).Scan(&src, &hls, &reel) != nil {
		return
	}
	a.removeUnderMedia(src)
	if hls != "" {
		a.removeUnderMedia(filepath.Join(a.Cfg.MediaRoot, filepath.Dir(hls)))
	}
	if reel != nil {
		var p, sd string
		if a.DB.QueryRow(ctx, `DELETE FROM reels WHERE id=$1 RETURNING path,COALESCE(path_sd,'')`, *reel).Scan(&p, &sd) == nil {
			for _, x := range []string{p, sd} {
				if x != "" {
					a.removeUnderMedia(filepath.Join(a.Cfg.MediaRoot, x))
				}
			}
		}
	}
}

// removeUnderMedia فقط داخل پوشه رسانه چیزی را حذف می‌کند
func (a *App) removeUnderMedia(p string) {
	root, _ := filepath.Abs(a.Cfg.MediaRoot)
	abs, _ := filepath.Abs(p)
	if p != "" && strings.HasPrefix(abs, root+string(os.PathSeparator)) {
		os.RemoveAll(abs)
	}
}

func (a *App) AdminUploadFile(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	role, variant := r.URL.Query().Get("role"), r.URL.Query().Get("variant")
	if role == "reel" {
		variant = "edited"
	}
	if !fileRoles[role] || !fileVariants[variant] {
		httpErr(w, 400, "نوع فایل نامعتبر است")
		return
	}
	var kind, main string
	if a.DB.QueryRow(r.Context(), `SELECT kind,variant FROM media WHERE id=$1`, id).Scan(&kind, &main) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	if role == kind && variant == main {
		httpErr(w, 400, "این جایگاه، فایل اصلی اثر است؛ برای تغییر آن از «جایگزینی فایل» استفاده کنید.")
		return
	}
	mr, err := r.MultipartReader()
	if err != nil {
		httpErr(w, 400, "درخواست multipart لازم است")
		return
	}
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			httpErr(w, 400, "خطا در خواندن فرم")
			return
		}
		if part.FileName() == "" {
			continue
		}
		ext := strings.ToLower(filepath.Ext(part.FileName()))
		if !allowedExt[ext] {
			httpErr(w, 400, "فرمت پشتیبانی نمی‌شود: "+ext)
			return
		}
		rnd := make([]byte, 8)
		rand.Read(rnd)
		dir := filepath.Join(a.Cfg.MediaRoot, "src")
		os.MkdirAll(dir, 0o755)
		dst := filepath.Join(dir, "f-"+hex.EncodeToString(rnd)+ext)
		f, err := os.Create(dst)
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		_, err = io.Copy(f, part)
		f.Close()
		if err != nil {
			os.Remove(dst)
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		// فایل قبلیِ همین جایگاه پس از دریافت کامل فایل تازه حذف می‌شود
		var old int64
		if a.DB.QueryRow(r.Context(), `SELECT id FROM media_files WHERE media_id=$1 AND role=$2 AND variant=$3`, id, role, variant).Scan(&old) == nil {
			a.removeFile(r.Context(), old)
		}
		var fid int64
		if a.DB.QueryRow(r.Context(), `INSERT INTO media_files(media_id,role,variant,source_path) VALUES($1,$2,$3,$4) RETURNING id`, id, role, variant, dst).Scan(&fid) != nil {
			os.Remove(dst)
			httpErr(w, 500, "خطای سرور")
			return
		}
		a.RDB.LPush(r.Context(), "queue:file", strconv.FormatInt(fid, 10))
		a.invalidateLists(r)
		writeJSON(w, 200, map[string]any{"id": fid, "status": "uploaded"})
		return
	}
	httpErr(w, 400, "فایل ارسال نشده")
}

func (a *App) AdminDeleteFile(w http.ResponseWriter, r *http.Request) {
	var fid int64
	if a.DB.QueryRow(r.Context(), `SELECT id FROM media_files WHERE id=$1 AND media_id=$2`, pid(r, "fid"), pid(r, "id")).Scan(&fid) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.removeFile(r.Context(), fid)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminSetVariant(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Variant string `json:"variant"`
	}
	if !decode(r, &in) || !fileVariants[in.Variant] {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	tag, err := a.DB.Exec(r.Context(), `UPDATE media m SET variant=$2 WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM media_files f WHERE f.media_id=m.id AND f.role=m.kind AND f.variant=$2)`, pid(r, "id"), in.Variant)
	if err != nil || tag.RowsAffected() == 0 {
		httpErr(w, 409, "فایلی با این نسخه از قبل ثبت شده است")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ---------- لیست‌های پخش مدیر ----------

const plCovers = `ARRAY(SELECT m.cover_url FROM playlist_items i JOIN media m ON m.id=i.media_id WHERE i.playlist_id=p.id AND m.status='published' AND COALESCE(m.cover_url,'')<>'' ORDER BY i.position LIMIT 4) AS covers`

// Lists لیست‌های منتشرشده برای صفحه اصلی و صفحه «لیست‌های پخش»
func (a *App) Lists(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 60e9, func() (any, int) {
		rows, err := a.rowsJSON(r.Context(), `SELECT p.id,p.title,COALESCE(p.description,'') AS description,COALESCE(p.cover_url,'') AS cover_url,p.cover_style,`+plCovers+`,
count(m.id) AS count,count(m.id) FILTER (WHERE m.kind='video') AS videos,COALESCE(sum(m.duration_sec),0) AS duration_sec,
COALESCE(string_agg(m.title,' '),'') AS search
FROM playlists p JOIN playlist_items i ON i.playlist_id=p.id JOIN media m ON m.id=i.media_id AND m.status='published'
WHERE p.curated AND p.visibility='public' GROUP BY p.id ORDER BY p.sort_order, p.id DESC LIMIT 200`)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return rows, 200
	})
}

func (a *App) AdminLists(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT p.id,p.title,COALESCE(p.cover_url,'') AS cover_url,p.visibility='public' AS published,p.cover_style,`+plCovers+`,
(SELECT count(*) FROM playlist_items i WHERE i.playlist_id=p.id) AS count FROM playlists p WHERE p.curated ORDER BY p.sort_order, p.id DESC`)
}

type listIn struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Cover       string `json:"cover_url"`
	Published   bool   `json:"published"`
}

func (in *listIn) clean() bool {
	in.Title = clip(cleanText(in.Title), 150)
	in.Description = clip(cleanText(in.Description), 600)
	return in.Title != "" && (in.Cover == "" || safeLink(in.Cover))
}

func visOf(published bool) string {
	if published {
		return "public"
	}
	return "private"
}

func (a *App) AdminCreateList(w http.ResponseWriter, r *http.Request) {
	var in listIn
	if !decode(r, &in) || !in.clean() {
		httpErr(w, 400, "عنوان لازم است")
		return
	}
	var id int64
	if err := a.DB.QueryRow(r.Context(), `INSERT INTO playlists(owner_id,title,description,cover_url,visibility,curated) VALUES($1,$2,$3,NULLIF($4,''),$5,true) RETURNING id`,
		uid(r), in.Title, in.Description, in.Cover, visOf(in.Published)).Scan(&id); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]int64{"id": id})
}

func (a *App) AdminGetList(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT id,title,COALESCE(description,'') AS description,COALESCE(cover_url,'') AS cover_url,cover_style,visibility='public' AS published FROM playlists WHERE id=$1 AND curated`, pid(r, "id"))
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	items, err := a.rowsJSON(r.Context(), `SELECT `+cardCols+`,m.status FROM playlist_items i JOIN media m ON m.id=i.media_id LEFT JOIN artists a ON a.id=m.artist_id WHERE i.playlist_id=$1 ORDER BY i.position,m.id`, pid(r, "id"))
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	rows[0]["items"] = items
	writeJSON(w, 200, rows[0])
}

func (a *App) AdminUpdateList(w http.ResponseWriter, r *http.Request) {
	var in listIn
	if !decode(r, &in) || !in.clean() {
		httpErr(w, 400, "عنوان لازم است")
		return
	}
	tag, err := a.DB.Exec(r.Context(), `UPDATE playlists SET title=$2,description=$3,cover_url=NULLIF($4,''),visibility=$5 WHERE id=$1 AND curated`,
		pid(r, "id"), in.Title, in.Description, in.Cover, visOf(in.Published))
	if err != nil || tag.RowsAffected() == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// نمونه‌های آماده کاور لیست؛ خالی یعنی ترکیب خودکار کاور آثار
var listCoverStyles = map[string]bool{"": true, "wide": true, "strips": true, "fan": true, "emerald": true, "gold": true, "night": true, "crimson": true}

// AdminListCover فقط کاور لیست را عوض می‌کند: یک نمونه آماده یا تصویر دلخواه
func (a *App) AdminListCover(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Cover string `json:"cover_url"`
		Style string `json:"cover_style"`
	}
	if !decode(r, &in) || !listCoverStyles[in.Style] || (in.Cover != "" && !safeLink(in.Cover)) {
		httpErr(w, 400, "کاور نامعتبر است")
		return
	}
	tag, err := a.DB.Exec(r.Context(), `UPDATE playlists SET cover_url=NULLIF($2,''),cover_style=$3 WHERE id=$1 AND curated`, pid(r, "id"), in.Cover, in.Style)
	if err != nil || tag.RowsAffected() == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminDeleteList(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM playlists WHERE id=$1 AND curated`, pid(r, "id"))
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// AdminListItems کل فهرست را با ترتیب تازه جایگزین می‌کند (افزودن، حذف و جابه‌جایی)
func (a *App) AdminListItems(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaIDs []int64 `json:"media_ids"`
	}
	if !decode(r, &in) || len(in.MediaIDs) > 500 {
		httpErr(w, 400, "درخواست نامعتبر (حداکثر ۵۰۰ اثر)")
		return
	}
	id, ctx := pid(r, "id"), r.Context()
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(ctx)
	var ok int
	if tx.QueryRow(ctx, `SELECT 1 FROM playlists WHERE id=$1 AND curated FOR UPDATE`, id).Scan(&ok) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	if _, err = tx.Exec(ctx, `DELETE FROM playlist_items WHERE playlist_id=$1`, id); err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO playlist_items(playlist_id,media_id,position)
SELECT $1,x.id,x.pos FROM unnest($2::bigint[]) WITH ORDINALITY AS x(id,pos) JOIN media m ON m.id=x.id ON CONFLICT DO NOTHING`, id, in.MediaIDs)
	}
	if err != nil || tx.Commit(ctx) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminOrderLists(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDs []int64 `json:"ids"`
	}
	if !decode(r, &in) || len(in.IDs) > 500 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE playlists p SET sort_order=x.pos FROM unnest($1::bigint[]) WITH ORDINALITY AS x(id,pos) WHERE p.id=x.id AND p.curated`, in.IDs)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// WithQueryID شناسه را از ?id= به پارامتر مسیر تبدیل می‌کند
func WithQueryID(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		chi.RouteContext(r.Context()).URLParams.Add("id", r.URL.Query().Get("id"))
		h(w, r)
	}
}
