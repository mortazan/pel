package app

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode"

	"github.com/go-chi/chi/v5"
)

var allowedExt = map[string]bool{".mp4": true, ".mov": true, ".mkv": true, ".webm": true,
	".mp3": true, ".wav": true, ".m4a": true, ".aac": true, ".flac": true, ".ogg": true}

func slugify(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			dash = false
		} else if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	rnd := make([]byte, 3)
	rand.Read(rnd)
	return strings.Trim(b.String(), "-") + "-" + hex.EncodeToString(rnd)
}

// UploadMedia فایل را استریم‌شده (بدون بارگذاری در RAM) ذخیره و کار پردازش را وارد صف می‌کند.
func (a *App) UploadMedia(w http.ResponseWriter, r *http.Request) {
	mr, err := r.MultipartReader()
	if err != nil {
		httpErr(w, 400, "درخواست multipart لازم است")
		return
	}
	fields := map[string]string{}
	var tmp, ext, sum string
	srcDir := filepath.Join(a.Cfg.MediaRoot, "src")
	os.MkdirAll(srcDir, 0o755)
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
			b, _ := io.ReadAll(io.LimitReader(part, 1<<20))
			fields[part.FormName()] = string(b)
			continue
		}
		ext = strings.ToLower(filepath.Ext(part.FileName()))
		if !allowedExt[ext] {
			httpErr(w, 400, "فرمت پشتیبانی نمی‌شود: "+ext)
			return
		}
		rnd := make([]byte, 8)
		rand.Read(rnd)
		tmp = filepath.Join(srcDir, hex.EncodeToString(rnd)+ext)
		f, err := os.Create(tmp)
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		h := sha256.New()
		_, err = io.Copy(io.MultiWriter(f, h), part)
		sum = hex.EncodeToString(h.Sum(nil))
		f.Close()
		if err != nil {
			os.Remove(tmp)
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
	}
	title, kind := fields["title"], fields["kind"]
	if tmp == "" || title == "" || (kind != "video" && kind != "audio") {
		if tmp != "" {
			os.Remove(tmp)
		}
		httpErr(w, 400, "title، kind (video یا audio) و file لازم است")
		return
	}
	var dupSlug string
	if a.DB.QueryRow(r.Context(), `SELECT slug FROM media WHERE sha256=$1 LIMIT 1`, sum).Scan(&dupSlug) == nil && fields["force"] != "1" {
		os.Remove(tmp)
		writeJSON(w, 409, map[string]string{"error": "این فایل قبلاً بارگذاری شده است", "existing_slug": dupSlug})
		return
	}
	slug := slugify(title)
	final := filepath.Join(srcDir, slug+ext)
	os.Rename(tmp, final)
	var id int64
	err = a.DB.QueryRow(r.Context(), `INSERT INTO media(slug,title,description,kind,source_path,sha256)
VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
		slug, title, fields["description"], kind, final, sum).Scan(&id)
	if err != nil {
		httpErr(w, 500, "خطای دیتابیس")
		return
	}
	if fields["terms"] != "" {
		var t MediaTerms
		if json.Unmarshal([]byte(fields["terms"]), &t) != nil || a.saveTerms(r.Context(), id, t) != nil {
			log.Printf("upload %d: terms not saved", id)
		}
	}
	a.RDB.LPush(r.Context(), "queue:media", strconv.FormatInt(id, 10))
	writeJSON(w, 200, map[string]any{"id": id, "slug": slug, "status": "uploaded"})
}

func (a *App) Publish(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	var firstTime bool
	a.DB.QueryRow(r.Context(), `SELECT published_at IS NULL FROM media WHERE id=$1`, id).Scan(&firstTime)
	tag, err := a.DB.Exec(r.Context(), `UPDATE media SET status='published', published_at=COALESCE(published_at, now())
WHERE id=$1 AND status IN ('draft','published')`, id)
	if err != nil || tag.RowsAffected() == 0 {
		httpErr(w, 400, "رسانه آماده انتشار نیست")
		return
	}
	go a.indexOne(id)
	a.DB.Exec(r.Context(), `UPDATE reels SET status='published',published_at=COALESCE(published_at,now()) WHERE id IN (SELECT reel_id FROM media_files WHERE media_id=$1)`, id)
	// اعلان وب فقط برای اولین انتشار و در صورت نخواستن (notify=0) ارسال نمی‌شود
	if firstTime && r.URL.Query().Get("notify") != "0" {
		a.RDB.RPush(r.Context(), "queue:notify", id)
	}
	var dlSlug string
	if a.DB.QueryRow(r.Context(), `SELECT slug FROM media WHERE id=$1 AND kind='audio' AND downloadable AND COALESCE(source_path,'')<>''`, id).Scan(&dlSlug) == nil {
		a.EnqueueDownload(r.Context(), dlSlug) // فایل دانلودی پیش از اولین درخواست آماده شود
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) indexDoc(doc map[string]any) {
	b, _ := json.Marshal([]any{doc})
	req, _ := http.NewRequest("POST", a.Cfg.MeiliURL+"/indexes/media/documents", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	if a.Cfg.MeiliKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.MeiliKey)
	}
	if resp, err := meiliClient.Do(req); err == nil {
		resp.Body.Close()
	}
}

func (a *App) invalidateLists(r *http.Request) {
	iter := a.RDB.Scan(r.Context(), 0, "c:/api/*", 500).Iterator()
	for iter.Next(r.Context()) {
		a.RDB.Del(r.Context(), iter.Val())
	}
}

func (a *App) CreateArtist(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name   string `json:"name"`
		Slug   string `json:"slug"`
		Bio    string `json:"bio"`
		Role   string `json:"role"`
		Avatar string `json:"avatar_url"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || strings.TrimSpace(in.Name) == "" || (in.Avatar != "" && !safeLink(in.Avatar)) {
		httpErr(w, 400, "نام (و آدرس تصویر معتبر) لازم است")
		return
	}
	if in.Slug == "" {
		in.Slug = baseSlug(in.Name)
	}
	if in.Role != "sokhanran" {
		in.Role = "madah"
	}
	var id int64
	if err := a.DB.QueryRow(r.Context(), `INSERT INTO artists(slug,name,bio,role,avatar_url) VALUES($1,$2,$3,$4,NULLIF($5,'')) RETURNING id`, in.Slug, in.Name, in.Bio, in.Role, in.Avatar).Scan(&id); err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]int64{"id": id})
}

func (a *App) CreateCategory(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name     string `json:"name"`
		Slug     string `json:"slug"`
		Kind     string `json:"kind"`
		ParentID *int64 `json:"parent_id"`
		Image    string `json:"image_url"`
		Month    *int   `json:"hijri_month"`
		Day      *int   `json:"hijri_day"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || strings.TrimSpace(in.Name) == "" || (in.Image != "" && !safeLink(in.Image)) || !validHijri(in.Month, in.Day) {
		httpErr(w, 400, "نام (و آدرس تصویر معتبر) لازم است")
		return
	}
	if in.Slug == "" {
		in.Slug = baseSlug(in.Name)
	}
	if in.Kind == "" {
		in.Kind = "topic"
	}
	var id int64
	if err := a.DB.QueryRow(r.Context(), `INSERT INTO categories(slug,name,kind,parent_id,image_url,hijri_month,hijri_day) VALUES($1,$2,$3,$4,$5,NULLIF($6::int,0),NULLIF($7::int,0)) RETURNING id`,
		in.Slug, in.Name, in.Kind, in.ParentID, in.Image, in.Month, in.Day).Scan(&id); err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]int64{"id": id})
}
