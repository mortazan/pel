package app

import (
	"encoding/json"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

func (a *App) dropTaggedCache(slug string) {
	files, _ := filepath.Glob(filepath.Join(a.Cfg.MediaRoot, "downloads", slug+"-*.mp3"))
	for _, f := range files {
		os.Remove(f)
	}
}

// SetTags فیلدهای ID3 را ذخیره می‌کند؛ فایل اصلی تغییر نمی‌کند و نسخه دانلودی دوباره ساخته می‌شود.
func (a *App) SetTags(w http.ResponseWriter, r *http.Request) {
	var in map[string]string
	if !decode(r, &in) {
		httpErr(w, 400, "یک شیء JSON از فیلدها بفرستید (title, artist, album, composer, genre, date, track, publisher, copyright, comment)")
		return
	}
	b, _ := json.Marshal(in)
	id := pid(r, "id")
	a.DB.Exec(r.Context(), `INSERT INTO audio_tags(media_id,tags) VALUES($1,$2::jsonb) ON CONFLICT (media_id) DO UPDATE SET tags=EXCLUDED.tags`, id, string(b))
	var slug string
	a.DB.QueryRow(r.Context(), `SELECT slug FROM media WHERE id=$1`, id).Scan(&slug)
	a.dropTaggedCache(slug)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// BulkTags یک مجموعه فیلد را روی چند اثر اعمال می‌کند و در صورت نیاز شماره قطعه را خودکار می‌گذارد.
func (a *App) BulkTags(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDs    []int64           `json:"ids"`
		Set    map[string]string `json:"set"`
		Number bool              `json:"number"`
	}
	if !decode(r, &in) || len(in.IDs) == 0 || len(in.IDs) > 500 {
		httpErr(w, 400, "ids (حداکثر ۵۰۰) لازم است")
		return
	}
	for i, id := range in.IDs {
		set := map[string]string{}
		for k, v := range in.Set {
			set[k] = v
		}
		if in.Number {
			set["track"] = strconv.Itoa(i + 1)
		}
		b, _ := json.Marshal(set)
		a.DB.Exec(r.Context(), `INSERT INTO audio_tags(media_id,tags) VALUES($1,$2::jsonb) ON CONFLICT (media_id) DO UPDATE SET tags=audio_tags.tags || EXCLUDED.tags`, id, string(b))
		var slug string
		if a.DB.QueryRow(r.Context(), `SELECT slug FROM media WHERE id=$1`, id).Scan(&slug) == nil {
			a.dropTaggedCache(slug)
		}
	}
	writeJSON(w, 200, map[string]int{"updated": len(in.IDs)})
}

func (a *App) SetDownloadable(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Downloadable bool `json:"downloadable"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE media SET downloadable=$2 WHERE id=$1`, pid(r, "id"), in.Downloadable)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AIDraft(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT draft,created_at FROM ai_drafts WHERE media_id=$1`, pid(r, "id"))
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "پیش‌نویسی وجود ندارد")
		return
	}
	writeJSON(w, 200, rows[0])
}

// UploadImage تصویر گالری را ذخیره، ابعاد را استخراج و بندانگشتی می‌سازد.
func (a *App) UploadImage(w http.ResponseWriter, r *http.Request) {
	mr, err := r.MultipartReader()
	if err != nil {
		httpErr(w, 400, "درخواست multipart لازم است")
		return
	}
	fields := map[string]string{}
	var saved, ext string
	dir := filepath.Join(a.Cfg.MediaRoot, "gallery")
	os.MkdirAll(dir, 0o755)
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
			b, _ := io.ReadAll(io.LimitReader(part, 1<<16))
			fields[part.FormName()] = string(b)
			continue
		}
		ext = strings.ToLower(filepath.Ext(part.FileName()))
		if ext != ".jpg" && ext != ".jpeg" && ext != ".png" {
			httpErr(w, 400, "فقط JPG و PNG پشتیبانی می‌شود")
			return
		}
		saved = filepath.Join(dir, "tmp-"+randHex(6)+ext)
		f, err := os.Create(saved)
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		_, err = io.Copy(f, io.LimitReader(part, 50<<20))
		f.Close()
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
	}
	slug := fields["slug"]
	if saved == "" || slug == "" || fields["title"] == "" {
		httpErr(w, 400, "slug، title و file لازم است")
		return
	}
	final := filepath.Join(dir, slug+ext)
	os.Rename(saved, final)
	fh, err := os.Open(final)
	if err != nil {
		httpErr(w, 500, "خطای فایل")
		return
	}
	cfg, _, err := image.DecodeConfig(fh)
	fh.Close()
	if err != nil {
		os.Remove(final)
		httpErr(w, 400, "تصویر نامعتبر است")
		return
	}
	thumb := filepath.Join(dir, slug+"-thumb.jpg")
	exec.Command("ffmpeg", "-y", "-loglevel", "error", "-i", final, "-vf", "scale=480:-2", thumb).Run()
	ori := "square"
	if cfg.Width > cfg.Height {
		ori = "landscape"
	} else if cfg.Width < cfg.Height {
		ori = "portrait"
	}
	tags := []string{}
	for _, t := range strings.Split(fields["tags"], ",") {
		if t = strings.TrimSpace(t); t != "" {
			tags = append(tags, t)
		}
	}
	if nf, _, err := replaceWithWebP(final); err == nil { // نسخه WebP جای اصل را می‌گیرد
		final, ext = nf, filepath.Ext(nf)
	}
	thumbURL := a.Cfg.MediaBaseURL + "/gallery/" + slug + "-thumb.jpg"
	if _, err := os.Stat(thumb); err != nil {
		thumbURL = ""
	}
	_, err = a.DB.Exec(r.Context(), `INSERT INTO images(slug,title,url,thumb_url,width,height,orientation,photographer,place,license,tags)
VALUES($1,$2,$3,NULLIF($4,''),$5,$6,$7,$8,$9,$10,$11)`, slug, fields["title"], a.Cfg.MediaBaseURL+"/gallery/"+filepath.Base(final), thumbURL,
		cfg.Width, cfg.Height, ori, fields["photographer"], fields["place"], fields["license"], tags)
	if err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	writeJSON(w, 200, map[string]any{"slug": slug, "width": cfg.Width, "height": cfg.Height})
}

func (a *App) CreateRedirect(w http.ResponseWriter, r *http.Request) {
	var in struct {
		From string `json:"from"`
		To   string `json:"to"`
		Code int    `json:"code"`
	}
	if !decode(r, &in) || !strings.HasPrefix(in.From, "/") || in.To == "" {
		httpErr(w, 400, "from (با /) و to لازم است")
		return
	}
	if in.Code != 302 {
		in.Code = 301
	}
	a.DB.Exec(r.Context(), `INSERT INTO redirects(from_path,to_path,code) VALUES($1,$2,$3) ON CONFLICT (from_path) DO UPDATE SET to_path=EXCLUDED.to_path,code=EXCLUDED.code`, in.From, in.To, in.Code)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// RedirectLookup برای فرانت‌اند: آیا برای این مسیر ریدایرکت ثبت شده است؟
func (a *App) RedirectLookup(w http.ResponseWriter, r *http.Request) {
	var to string
	var code int
	if a.DB.QueryRow(r.Context(), `SELECT to_path,code FROM redirects WHERE from_path=$1`, r.URL.Query().Get("path")).Scan(&to, &code) != nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.Header().Set("Cache-Control", "public, s-maxage=300")
	writeJSON(w, 200, map[string]any{"to": to, "code": code})
}

// SEOAudit مشکلات رایج سئوی آرشیو را می‌شمارد.
func (a *App) SEOAudit(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT
(SELECT count(*) FROM media WHERE status='published' AND COALESCE(description,'')='') AS no_description,
(SELECT count(*) FROM media WHERE status='published' AND cover_url IS NULL) AS no_cover,
(SELECT count(*) FROM media WHERE status='published' AND artist_id IS NULL) AS no_artist,
(SELECT count(*) FROM media m WHERE status='published' AND NOT EXISTS (SELECT 1 FROM media_categories c WHERE c.media_id=m.id)) AS no_category,
(SELECT count(*) FROM media m WHERE status='published' AND kind='audio' AND NOT EXISTS (SELECT 1 FROM lyrics l WHERE l.media_id=m.id)) AS audio_without_lyrics,
(SELECT count(*) FROM (SELECT title FROM media WHERE status='published' GROUP BY title HAVING count(*)>1) t) AS duplicate_titles,
(SELECT count(*) FROM images WHERE COALESCE(title,'')='') AS images_without_alt`)
	if err != nil || len(rows) == 0 {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, rows[0])
}
