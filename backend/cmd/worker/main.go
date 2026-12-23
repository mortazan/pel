package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"plan3/internal/app"
)

type rung struct{ h, vb, ab int }

var ladder = []rung{{1080, 4500, 192}, {720, 2500, 128}, {480, 1200, 96}, {360, 700, 64}}

type probe struct {
	dur      float64
	height   int
	hasAudio bool
}

func ffprobe(path string) (probe, error) {
	out, err := exec.Command("ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path).Output()
	if err != nil {
		return probe{}, err
	}
	var j struct {
		Streams []struct {
			CodecType string `json:"codec_type"`
			Height    int    `json:"height"`
		} `json:"streams"`
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
	}
	if err := json.Unmarshal(out, &j); err != nil {
		return probe{}, err
	}
	p := probe{}
	p.dur, _ = strconv.ParseFloat(j.Format.Duration, 64)
	for _, s := range j.Streams {
		if s.CodecType == "video" && p.height == 0 {
			p.height = s.Height
		}
		if s.CodecType == "audio" {
			p.hasAudio = true
		}
	}
	return p, nil
}

func run(args ...string) error {
	cmd := exec.Command("ffmpeg", append([]string{"-y", "-loglevel", "error"}, args...)...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg: %w: %s", err, string(out))
	}
	return nil
}

func audioHLS(src, out string) error {
	args := []string{"-i", src, "-vn"}
	var vm []string
	for i, kb := range []int{128, 64} {
		args = append(args, "-map", "0:a:0", fmt.Sprintf("-c:a:%d", i), "aac", fmt.Sprintf("-b:a:%d", i), fmt.Sprintf("%dk", kb), fmt.Sprintf("-ac:%d", i), "2")
		vm = append(vm, fmt.Sprintf("a:%d,name:a%d", i, kb))
	}
	args = append(args, "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "vod",
		"-hls_segment_filename", filepath.Join(out, "%v_%03d.ts"),
		"-master_pl_name", "master.m3u8", "-var_stream_map", strings.Join(vm, " "), filepath.Join(out, "%v.m3u8"))
	return run(args...)
}

func videoHLS(src, out string, p probe) error {
	var rs []rung
	for _, r := range ladder {
		if r.h <= max(p.height, 360) {
			rs = append(rs, r)
		}
	}
	args := []string{"-i", src}
	var vm []string
	for i, r := range rs {
		args = append(args, "-map", "0:v:0")
		if p.hasAudio {
			args = append(args, "-map", "0:a:0")
		}
		args = append(args,
			fmt.Sprintf("-c:v:%d", i), "libx264", "-preset", "veryfast",
			fmt.Sprintf("-b:v:%d", i), fmt.Sprintf("%dk", r.vb),
			fmt.Sprintf("-maxrate:v:%d", i), fmt.Sprintf("%dk", r.vb*11/10),
			fmt.Sprintf("-bufsize:v:%d", i), fmt.Sprintf("%dk", r.vb*2),
			fmt.Sprintf("-filter:v:%d", i), fmt.Sprintf("scale=-2:%d", r.h),
			fmt.Sprintf("-g:v:%d", i), "48", fmt.Sprintf("-keyint_min:v:%d", i), "48", fmt.Sprintf("-sc_threshold:v:%d", i), "0")
		if p.hasAudio {
			args = append(args, fmt.Sprintf("-c:a:%d", i), "aac", fmt.Sprintf("-b:a:%d", i), fmt.Sprintf("%dk", r.ab))
			vm = append(vm, fmt.Sprintf("v:%d,a:%d,name:%dp", i, i, r.h))
		} else {
			vm = append(vm, fmt.Sprintf("v:%d,name:%dp", i, r.h))
		}
	}
	args = append(args, "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "vod",
		"-hls_segment_filename", filepath.Join(out, "%v_%03d.ts"),
		"-master_pl_name", "master.m3u8", "-var_stream_map", strings.Join(vm, " "), filepath.Join(out, "%v.m3u8"))
	return run(args...)
}

func process(ctx context.Context, a *app.App, id int64) error {
	var slug, kind, src string
	if err := a.DB.QueryRow(ctx, `UPDATE media SET status='processing', thumbs=NULL WHERE id=$1 RETURNING slug,kind,source_path`, id).Scan(&slug, &kind, &src); err != nil {
		return err
	}
	fail := func(err error) error {
		a.DB.Exec(ctx, `UPDATE media SET status='failed' WHERE id=$1`, id)
		return err
	}
	p, err := ffprobe(src)
	if err != nil {
		return fail(err)
	}
	out := filepath.Join(a.Cfg.MediaRoot, "hls", slug)
	os.MkdirAll(out, 0o755)
	cover := ""
	if kind == "audio" {
		err = audioHLS(src, out)
	} else {
		err = videoHLS(src, out, p)
		if err == nil {
			ss := fmt.Sprintf("%.0f", min(5, p.dur/2))
			if run("-ss", ss, "-i", src, "-frames:v", "1", "-vf", "scale=640:-2", filepath.Join(out, "cover.jpg")) == nil {
				cover = fmt.Sprintf("%s/hls/%s/cover.jpg", a.Cfg.MediaBaseURL, slug)
			}
		}
	}
	if err != nil {
		return fail(err)
	}
	_, err = a.DB.Exec(ctx, `UPDATE media SET status='draft', hls_path=$2, duration_sec=$3, cover_url=NULLIF($4,'') WHERE id=$1`,
		id, "hls/"+slug+"/master.m3u8", int(p.dur), cover)
	return err
}

// flushViews شمارنده‌های Redis را هر ۳۰ ثانیه به دیتابیس منتقل می‌کند.
func flushViews(ctx context.Context, a *app.App) {
	for range time.Tick(30 * time.Second) {
		iter := a.RDB.Scan(ctx, 0, "views:*", 500).Iterator()
		for iter.Next(ctx) {
			key := iter.Val()
			n, err := a.RDB.GetDel(ctx, key).Int64()
			if err != nil || n == 0 {
				continue
			}
			id, _ := strconv.ParseInt(strings.TrimPrefix(key, "views:"), 10, 64)
			a.DB.Exec(ctx, `UPDATE media SET views=views+$2 WHERE id=$1`, id, n)
		}
	}
}

func main() {
	ctx := context.Background()
	a, err := app.New(ctx, app.LoadConfig())
	if err != nil {
		log.Fatal(err)
	}
	if err := a.Migrate(ctx); err != nil {
		log.Fatal(err)
	}
	go flushViews(ctx, a)
	go func() {
		for range time.Tick(30 * time.Second) {
			a.FlushStats(ctx)
		}
	}()
	go publisherLoop(ctx, a)
	go flushReelViews(ctx, a)
	go thumbsLoop(ctx, a)
	go notifyLoop(ctx, a)
	go downloadLoop(ctx, a)
	log.Println("worker started")
	for {
		res, err := a.RDB.BRPop(ctx, 0, "queue:media", "queue:ai", "queue:clip", "queue:file").Result()
		if err != nil {
			time.Sleep(time.Second)
			continue
		}
		id, _ := strconv.ParseInt(res[1], 10, 64)
		if res[0] == "queue:ai" {
			if err := transcribe(ctx, a, id); err != nil {
				log.Println("transcribe failed:", id, err)
			} else if err := suggestMeta(ctx, a, id); err != nil {
				log.Println("ai meta failed:", id, err)
			}
			continue
		}
		if res[0] == "queue:file" {
			if err := processFile(ctx, a, id); err != nil {
				log.Println("file failed:", id, err)
			}
			continue
		}
		if res[0] == "queue:clip" {
			if err := processClip(ctx, a, id); err != nil {
				log.Println("clip failed:", id, err)
			}
			continue
		}
		log.Println("processing media", id)
		if err := process(ctx, a, id); err != nil {
			log.Println("failed:", id, err)
		} else {
			a.EnqueueThumbs(ctx, []int64{id})
			if a.Cfg.AIBaseURL != "" {
				a.RDB.LPush(ctx, "queue:ai", res[1])
			}
		}
	}
}
