package main

import (
	"context"
	"encoding/json"
	"fmt"
	"image/jpeg"
	"log"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"plan3/internal/app"
)

const (
	thumbW      = 160 // پهنای هر کادر
	thumbCols   = 10
	thumbMaxRow = 10
	thumbFrames = 400 // حداکثر تعداد کادر برای هر ویدئو
)

// genThumbs برای ویدئو ورق‌های تصویر پیش‌نمایش (Sprite) می‌سازد و مشخصاتشان را در دیتابیس می‌گذارد.
func genThumbs(ctx context.Context, a *app.App, id int64) error {
	a.RDB.SRem(ctx, "thumbs:queued", id)
	var slug, kind, src string
	var hls *string
	var dur *int
	if err := a.DB.QueryRow(ctx, `SELECT slug,kind,COALESCE(source_path,''),hls_path,duration_sec FROM media WHERE id=$1`, id).Scan(&slug, &kind, &src, &hls, &dur); err != nil {
		return err
	}
	if kind != "video" || hls == nil || dur == nil || *dur < 4 {
		return nil
	}
	in := src
	if st, err := os.Stat(in); err != nil || st.IsDir() {
		// فایل اصلی نیست؛ از پلی‌لیست HLS روی دیسک (کیفیت پایین‌تر کافی است)
		in = filepath.Join(a.Cfg.MediaRoot, *hls)
		if _, err := os.Stat(in); err != nil {
			return fmt.Errorf("منبع ویدئو پیدا نشد")
		}
	}
	d := float64(*dur)
	iv := int(math.Max(2, math.Ceil(d/thumbFrames)))
	frames := int(d/float64(iv)) + 1
	rows := thumbMaxRow
	if frames <= thumbCols*thumbMaxRow {
		rows = (frames + thumbCols - 1) / thumbCols
	}

	base := filepath.Join(a.Cfg.MediaRoot, "hls", filepath.Base(slug))
	tmp := filepath.Join(base, "thumbs.tmp")
	final := filepath.Join(base, "thumbs")
	os.RemoveAll(tmp)
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		return err
	}
	defer os.RemoveAll(tmp)

	cctx, cancel := context.WithTimeout(ctx, 45*time.Minute)
	defer cancel()
	vf := fmt.Sprintf("fps=1/%d,scale=%d:-2,tile=%dx%d", iv, thumbW, thumbCols, rows)
	cmd := exec.CommandContext(cctx, "nice", "-n", "10", "ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-threads", "2", "-i", in, "-an", "-sn", "-vf", vf, "-q:v", "6", filepath.Join(tmp, "sheet_%03d.jpg"))
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg thumbs: %w: %s", err, strings.TrimSpace(string(out)))
	}
	sheets, _ := filepath.Glob(filepath.Join(tmp, "sheet_*.jpg"))
	sort.Strings(sheets)
	if len(sheets) == 0 {
		return fmt.Errorf("هیچ تصویری ساخته نشد")
	}
	f, err := os.Open(sheets[0])
	if err != nil {
		return err
	}
	cfg, err := jpeg.DecodeConfig(f)
	f.Close()
	if err != nil {
		return err
	}
	th := cfg.Height / rows
	if th < 8 || cfg.Width/thumbCols < 8 {
		return fmt.Errorf("ابعاد تصویر پیش‌نمایش نامعتبر است")
	}
	count := frames
	if max := len(sheets) * thumbCols * rows; count > max {
		count = max
	}
	meta, _ := json.Marshal(map[string]any{
		"interval": iv, "cols": thumbCols, "rows": rows, "w": cfg.Width / thumbCols, "h": th,
		"count": count, "sheets": len(sheets), "ver": time.Now().Unix(),
	})
	os.RemoveAll(final)
	if err := os.Rename(tmp, final); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, `UPDATE media SET thumbs=$2::jsonb WHERE id=$1`, id, string(meta)); err != nil {
		return err
	}
	// کش جزئیات اثر را باطل کن تا پیش‌نمایش فوراً در صفحه بیاید
	a.RDB.Del(ctx, "c:/api/media/"+slug)
	return nil
}

// thumbsLoop صف ساخت پیش‌نمایش را جدا از صف پردازش اصلی می‌خواند تا ویدئوهای بلند، آپلود تازه را معطل نکنند.
func thumbsLoop(ctx context.Context, a *app.App) {
	for {
		res, err := a.RDB.BRPop(ctx, 0, "queue:thumbs").Result()
		if err != nil {
			time.Sleep(time.Second)
			continue
		}
		id, _ := strconv.ParseInt(res[1], 10, 64)
		if err := genThumbs(ctx, a, id); err != nil {
			log.Println("thumbs failed:", id, err)
		}
	}
}
