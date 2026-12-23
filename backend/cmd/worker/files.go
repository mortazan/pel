package main

// پردازش فایل‌های جانبی اثر: صوت و ویدئو به HLS، و ریلز به MP4 عمودی.
import (
	"context"
	"fmt"
	"os"
	"path/filepath"

	"plan3/internal/app"
)

func processFile(ctx context.Context, a *app.App, id int64) error {
	var role, src, slug, mstatus, title string
	var mediaID int64
	if err := a.DB.QueryRow(ctx, `UPDATE media_files f SET status='processing' FROM media m WHERE f.id=$1 AND m.id=f.media_id
RETURNING f.role,f.source_path,m.slug,m.status,m.id,m.title`, id).Scan(&role, &src, &slug, &mstatus, &mediaID, &title); err != nil {
		return err
	}
	fail := func(err error) error {
		a.DB.Exec(ctx, `UPDATE media_files SET status='failed' WHERE id=$1`, id)
		return err
	}
	p, err := ffprobe(src)
	if err != nil {
		return fail(err)
	}
	if role != "audio" && p.height == 0 {
		return fail(fmt.Errorf("فایل تصویر ندارد"))
	}
	root := a.Cfg.MediaRoot
	if role == "reel" {
		return reelFile(ctx, a, id, mediaID, src, slug, title, mstatus, p, fail)
	}
	rel := fmt.Sprintf("hls/%s/f%d", slug, id)
	out := filepath.Join(root, rel)
	os.MkdirAll(out, 0o755)
	cover := ""
	if role == "audio" {
		err = audioHLS(src, out)
	} else if err = videoHLS(src, out, p); err == nil {
		ss := fmt.Sprintf("%.0f", min(5, p.dur/2))
		if run("-ss", ss, "-i", src, "-frames:v", "1", "-vf", "scale=640:-2", filepath.Join(out, "cover.jpg")) == nil {
			cover = a.Cfg.MediaBaseURL + "/" + rel + "/cover.jpg"
		}
	}
	if err != nil {
		return fail(err)
	}
	_, err = a.DB.Exec(ctx, `UPDATE media_files SET status='ready',hls_path=$2,duration_sec=$3,cover_url=NULLIF($4,'') WHERE id=$1`, id, rel+"/master.m3u8", int(p.dur), cover)
	dropCache(ctx, a)
	return err
}

func reelFile(ctx context.Context, a *app.App, id, mediaID int64, src, slug, title, mstatus string, p probe, fail func(error) error) error {
	root := a.Cfg.MediaRoot
	os.MkdirAll(filepath.Join(root, "clips"), 0o755)
	rel, sd, cov := fmt.Sprintf("clips/file-%d.mp4", id), fmt.Sprintf("clips/file-%d-sd.mp4", id), fmt.Sprintf("clips/file-%d.jpg", id)
	out := filepath.Join(root, rel)
	fc := "[0:v]split=2[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:3[bg];" +
		"[b]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]"
	if err := run("-i", src, "-filter_complex", fc, "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
		"-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out); err != nil {
		return fail(err)
	}
	if run("-i", out, "-vf", "scale=720:1280", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p",
		"-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", filepath.Join(root, sd)) != nil {
		sd = ""
	}
	coverURL := ""
	if run("-ss", fmt.Sprintf("%.1f", minF(1, p.dur/2)), "-i", out, "-frames:v", "1", "-vf", "scale=540:-2", filepath.Join(root, cov)) == nil {
		coverURL = a.Cfg.MediaBaseURL + "/" + cov
	}
	// ریلز اثرِ منتشرنشده پیش‌نویس می‌ماند و با انتشار اثر منتشر می‌شود
	status := "draft"
	if mstatus == "published" {
		status = "published"
	}
	var reelID int64
	if err := a.DB.QueryRow(ctx, `INSERT INTO reels(media_id,slug,caption,path,path_sd,duration_sec,cover_url,status,published_at)
VALUES($1,$2,$3,$4,NULLIF($5,''),$6,NULLIF($7,''),$8,CASE WHEN $8='published' THEN now() END) RETURNING id`,
		mediaID, fmt.Sprintf("f-%d-%s", id, slug), title, rel, sd, float32(p.dur), coverURL, status).Scan(&reelID); err != nil {
		return fail(err)
	}
	_, err := a.DB.Exec(ctx, `UPDATE media_files SET status='ready',reel_id=$2,duration_sec=$3,cover_url=NULLIF($4,'') WHERE id=$1`, id, reelID, int(p.dur), coverURL)
	dropCache(ctx, a)
	return err
}

func dropCache(ctx context.Context, a *app.App) {
	iter := a.RDB.Scan(ctx, 0, "c:/api/*", 500).Iterator()
	for iter.Next(ctx) {
		a.RDB.Del(ctx, iter.Val())
	}
}
