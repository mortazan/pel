package app

import (
	"archive/zip"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type taggedFile struct {
	Path, Title string
}

type tagSpec struct {
	taggedFile
	src, cover string
	meta       map[string]string
}

// taggedSpec مشخصات نسخه MP3 دانلودی را برمی‌گرداند؛ نام فایل به برچسب‌ها و کاور وابسته است.
func (a *App) taggedSpec(ctx context.Context, slug string) (tagSpec, int, error) {
	var id int64
	var kind, title, src, cover, artist string
	var downloadable bool
	var tagsRaw []byte
	err := a.DB.QueryRow(ctx, `SELECT m.id,m.kind,m.title,COALESCE(m.source_path,''),COALESCE(m.cover_url,''),COALESCE(a.name,''),m.downloadable,COALESCE(t.tags,'{}'::jsonb)
FROM media m LEFT JOIN artists a ON a.id=m.artist_id LEFT JOIN audio_tags t ON t.media_id=m.id WHERE m.slug=$1 AND m.status='published'`, slug).
		Scan(&id, &kind, &title, &src, &cover, &artist, &downloadable, &tagsRaw)
	if err != nil {
		return tagSpec{}, 404, fmt.Errorf("یافت نشد")
	}
	if !downloadable {
		return tagSpec{}, 403, fmt.Errorf("دانلود این اثر مجاز نیست")
	}
	if kind != "audio" || src == "" {
		return tagSpec{}, 400, fmt.Errorf("دانلود برچسب‌دار فقط برای صوت است")
	}
	meta := map[string]string{"title": title, "artist": artist, "publisher": "Plan3", "comment": a.Cfg.SiteURL + "/m/" + slug}
	var over map[string]string
	json.Unmarshal(tagsRaw, &over)
	for k, v := range over {
		if v != "" {
			meta[k] = v
		}
	}
	var lyr string
	a.DB.QueryRow(ctx, `SELECT plain FROM lyrics WHERE media_id=$1 AND needs_review=false`, id).Scan(&lyr)
	if lyr != "" {
		meta["lyrics"] = lyr
	}
	mb, _ := json.Marshal(meta)
	sum := sha1.Sum(append(mb, []byte(cover)...))
	dir := filepath.Join(a.Cfg.MediaRoot, "downloads")
	os.MkdirAll(dir, 0o755)
	out := filepath.Join(dir, slug+"-"+hex.EncodeToString(sum[:4])+".mp3")
	return tagSpec{taggedFile{out, meta["title"]}, src, cover, meta}, 200, nil
}

// BuildTagged فایل دانلودی را می‌سازد (فقط در worker اجرا می‌شود؛ فایل اصلی دست‌نخورده می‌ماند).
func (a *App) BuildTagged(ctx context.Context, slug string) error {
	sp, _, err := a.taggedSpec(ctx, slug)
	if err != nil {
		return err
	}
	out, src, cover, meta := sp.Path, sp.src, sp.cover, sp.meta
	if _, err := os.Stat(out); err == nil {
		return nil
	}
	os.MkdirAll(filepath.Dir(out), 0o755)
	args := []string{"-y", "-loglevel", "error", "-i", src}
	coverPath := ""
	if strings.HasPrefix(cover, a.Cfg.MediaBaseURL) {
		coverPath = filepath.Join(a.Cfg.MediaRoot, strings.TrimPrefix(cover, a.Cfg.MediaBaseURL))
	}
	if _, err := os.Stat(coverPath); coverPath != "" && err == nil {
		args = append(args, "-i", coverPath, "-map", "0:a:0", "-map", "1:v:0", "-c:v", "mjpeg", "-disposition:v", "attached_pic",
			"-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)")
	} else {
		args = append(args, "-map", "0:a:0")
	}
	args = append(args, "-c:a", "libmp3lame", "-b:a", "192k", "-id3v2_version", "3")
	for k, v := range meta {
		args = append(args, "-metadata", k+"="+v)
	}
	f, err := os.CreateTemp(filepath.Dir(out), "build-*.mp3")
	if err != nil {
		return err
	}
	tmp := f.Name()
	f.Close()
	defer os.Remove(tmp) // پس از Rename دیگر وجود ندارد
	args = append(args, tmp)
	cctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	if b, err := exec.CommandContext(cctx, "ffmpeg", args...).CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg: %w: %s", err, b)
	}
	os.Chmod(tmp, 0o644)
	return os.Rename(tmp, out)
}

// EnqueueDownload ساخت فایل دانلودی را به صف worker می‌دهد؛ برای هر اثر هم‌زمان فقط یک کار در صف است.
func (a *App) EnqueueDownload(ctx context.Context, slug string) {
	if ok, _ := a.RDB.SetNX(ctx, "dl:pending:"+slug, 1, 30*time.Minute).Result(); ok {
		if err := a.RDB.LPush(ctx, "queue:download", slug).Err(); err != nil {
			a.RDB.Del(ctx, "dl:pending:"+slug)
		}
	}
}

// taggedReady فایل آماده را برمی‌گرداند؛ اگر نباشد ساختش را سفارش می‌دهد و تا wait منتظر می‌ماند.
func (a *App) taggedReady(ctx context.Context, slugs []string, wait time.Duration) (files []taggedFile, pending, code int, err error) {
	var todo []taggedFile
	for _, slug := range slugs {
		sp, c, e := a.taggedSpec(ctx, slug)
		if e != nil {
			code, err = c, e
			continue
		}
		if _, e := os.Stat(sp.Path); e != nil {
			if n, _ := a.RDB.Exists(ctx, "dl:fail:"+slug).Result(); n > 0 {
				code, err = 500, fmt.Errorf("ساخت فایل ناموفق بود؛ چند دقیقه بعد دوباره تلاش کنید")
				continue
			}
			a.EnqueueDownload(ctx, slug)
		}
		todo = append(todo, sp.taggedFile)
	}
	deadline := time.After(wait)
	for {
		files = files[:0]
		for _, f := range todo {
			if _, e := os.Stat(f.Path); e == nil {
				files = append(files, f)
			}
		}
		if len(files) == len(todo) {
			return files, 0, code, err
		}
		select {
		case <-ctx.Done():
			return files, len(todo) - len(files), code, err
		case <-deadline:
			return files, len(todo) - len(files), code, err
		case <-time.After(500 * time.Millisecond):
		}
	}
}

func preparing(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Retry-After", "5")
	w.Header().Set("Cache-Control", "no-store")
	if !strings.Contains(r.Header.Get("Accept"), "text/html") {
		httpErr(w, 503, "فایل در حال آماده‌سازی است؛ چند ثانیه بعد دوباره تلاش کنید")
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(202)
	io.WriteString(w, `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5"><title>آماده‌سازی دانلود</title><style>:root{color-scheme:light dark}body{font-family:system-ui,sans-serif;text-align:center;padding:4rem 1rem}</style><p>فایل در حال آماده‌سازی است. دانلود خودکار شروع می‌شود.</p><p><a href="javascript:history.back()">بازگشت</a></p>`)
}

func (a *App) DownloadMedia(w http.ResponseWriter, r *http.Request) {
	if !a.rateLimit(r.Context(), "dl:"+clientIP(r), 30, time.Minute) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	slug := chi.URLParam(r, "slug")
	files, pending, code, err := a.taggedReady(r.Context(), []string{slug}, 20*time.Second)
	if pending > 0 {
		preparing(w, r)
		return
	}
	if len(files) == 0 {
		httpErr(w, code, err.Error())
		return
	}
	f := files[0]
	w.Header().Set("Content-Disposition", `attachment; filename="`+slug+`.mp3"; filename*=UTF-8''`+url.PathEscape(f.Title)+".mp3")
	http.ServeFile(w, r, f.Path)
}

// DownloadZip چند اثر مجاز را در یک بسته ZIP می‌فرستد (حداکثر ۳۰ اثر).
func (a *App) DownloadZip(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Slugs []string `json:"slugs"`
	}
	if !decode(r, &in) || len(in.Slugs) == 0 || len(in.Slugs) > 30 {
		httpErr(w, 400, "بین ۱ تا ۳۰ اثر انتخاب کنید")
		return
	}
	if !a.rateLimit(r.Context(), "zip:"+clientIP(r), 5, 10*time.Minute) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	files, pending, _, _ := a.taggedReady(r.Context(), in.Slugs, 25*time.Second)
	if pending > 0 {
		preparing(w, r)
		return
	}
	if len(files) == 0 {
		httpErr(w, 404, "هیچ اثر قابل دانلودی یافت نشد")
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="plan3-pack.zip"`)
	zw := zip.NewWriter(w)
	defer zw.Close()
	for i, f := range files {
		src, err := os.Open(f.Path)
		if err != nil {
			continue
		}
		name := strings.NewReplacer("/", "-", "\\", "-").Replace(f.Title)
		e, err := zw.Create(fmt.Sprintf("%02d - %s.mp3", i+1, name))
		if err == nil {
			io.Copy(e, src)
		}
		src.Close()
	}
}
