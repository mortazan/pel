package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"plan3/internal/app"
)

type clipLine struct {
	t    float64
	text string
}

func assTime(t float64) string {
	cs := int(t * 100)
	return fmt.Sprintf("%d:%02d:%02d.%02d", cs/360000, (cs/6000)%60, (cs/100)%60, cs%100)
}

func buildASS(lines []clipLine, start, end float64) string {
	var b strings.Builder
	b.WriteString("[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n")
	b.WriteString("[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n")
	b.WriteString("Style: Default,Noto Naskh Arabic,72,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,3,1,2,80,80,300,1\n\n")
	b.WriteString("[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n")
	for i, l := range lines {
		if l.t < start || l.t >= end {
			continue
		}
		e := l.t + 6
		if i+1 < len(lines) && lines[i+1].t > l.t && lines[i+1].t < e {
			e = lines[i+1].t
		}
		if e > end {
			e = end
		}
		fmt.Fprintf(&b, "Dialogue: 0,%s,%s,Default,,0,0,0,,%s\n", assTime(l.t-start), assTime(e-start), strings.ReplaceAll(l.text, "\n", " "))
	}
	return b.String()
}

func lyricLines(ctx context.Context, a *app.App, mediaID int64) []clipLine {
	var lrc string
	if a.DB.QueryRow(ctx, `SELECT lrc FROM lyrics WHERE media_id=$1`, mediaID).Scan(&lrc) != nil {
		return nil
	}
	var out []clipLine
	for _, ln := range strings.Split(lrc, "\n") {
		ln = strings.TrimSpace(ln)
		if len(ln) < 10 || ln[0] != '[' {
			continue
		}
		end := strings.Index(ln, "]")
		if end < 0 {
			continue
		}
		parts := strings.SplitN(ln[1:end], ":", 2)
		if len(parts) != 2 {
			continue
		}
		mm, e1 := strconv.Atoi(parts[0])
		ss, e2 := strconv.ParseFloat(parts[1], 64)
		if e1 != nil || e2 != nil {
			continue
		}
		out = append(out, clipLine{float64(mm)*60 + ss, strings.TrimSpace(ln[end+1:])})
	}
	return out
}

func processClip(ctx context.Context, a *app.App, id int64) error {
	var kind, mkind, src, cover, slug string
	var start, end float64
	var optRaw []byte
	var mediaID int64
	err := a.DB.QueryRow(ctx, `SELECT c.kind,c.start_sec,c.end_sec,c.options,m.id,m.kind,m.source_path,COALESCE(m.cover_url,''),m.slug
FROM clip_jobs c JOIN media m ON m.id=c.media_id WHERE c.id=$1`, id).Scan(&kind, &start, &end, &optRaw, &mediaID, &mkind, &src, &cover, &slug)
	if err != nil {
		return err
	}
	fail := func(err error) error {
		a.DB.Exec(ctx, `UPDATE clip_jobs SET status='failed',error=$2 WHERE id=$1`, id, err.Error())
		return err
	}
	a.DB.Exec(ctx, `UPDATE clip_jobs SET status='processing' WHERE id=$1`, id)
	var opts struct {
		Lyrics   bool   `json:"lyrics"`
		Waveform bool   `json:"waveform"`
		Caption  string `json:"caption"`
		Publish  bool   `json:"publish"`
		Notify   bool   `json:"notify"`
	}
	json.Unmarshal(optRaw, &opts)
	dir := filepath.Join(a.Cfg.MediaRoot, "clips")
	os.MkdirAll(dir, 0o755)
	dur := fmt.Sprintf("%.2f", end-start)
	ss := fmt.Sprintf("%.2f", start)
	rel := fmt.Sprintf("clips/clip-%d.mp4", id)
	out := filepath.Join(a.Cfg.MediaRoot, rel)

	if kind == "ringtone" {
		rel = fmt.Sprintf("clips/ringtone-%d.m4a", id)
		out = filepath.Join(a.Cfg.MediaRoot, rel)
		if err := run("-ss", ss, "-t", dur, "-i", src, "-vn", "-af", "afade=t=in:d=0.3,afade=t=out:st="+fmt.Sprintf("%.2f", end-start-0.5)+":d=0.5", "-c:a", "aac", "-b:a", "128k", out); err != nil {
			return fail(err)
		}
	} else {
		ass := ""
		if opts.Lyrics {
			if ls := lyricLines(ctx, a, mediaID); len(ls) > 0 {
				ass = filepath.Join(dir, fmt.Sprintf("clip-%d.ass", id))
				os.WriteFile(ass, []byte(buildASS(ls, start, end)), 0o644)
				defer os.Remove(ass)
			}
		}
		tail := "[v0]null[v]"
		if ass != "" {
			tail = "[v0]ass=" + ass + "[v]"
		}
		enc := []string{"-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out}
		var args []string
		if mkind == "video" {
			fc := "[0:v]split=2[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:3[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[v0];" + tail
			args = append([]string{"-ss", ss, "-t", dur, "-i", src, "-filter_complex", fc, "-map", "[v]", "-map", "0:a?"}, enc...)
		} else {
			coverPath := ""
			if strings.HasPrefix(cover, a.Cfg.MediaBaseURL) {
				coverPath = filepath.Join(a.Cfg.MediaRoot, strings.TrimPrefix(cover, a.Cfg.MediaBaseURL))
			}
			var bg []string
			if _, err := os.Stat(coverPath); coverPath != "" && err == nil {
				bg = []string{"-loop", "1", "-framerate", "30", "-i", coverPath}
			} else {
				bg = []string{"-f", "lavfi", "-i", "color=c=0x10302b:s=1080x1920:r=30"}
			}
			fc := "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[bg];"
			if opts.Waveform {
				fc += "[1:a]showwaves=s=1080x240:mode=cline:colors=0x2fbf9b[w];[bg][w]overlay=0:H-h-260[v0];"
			} else {
				fc += "[bg]null[v0];"
			}
			fc += tail
			args = append(bg, "-ss", ss, "-t", dur, "-i", src, "-filter_complex", fc, "-map", "[v]", "-map", "1:a", "-t", dur, "-shortest")
			args = append(args, enc...)
		}
		if err := run(args...); err != nil {
			return fail(err)
		}
	}
	a.DB.Exec(ctx, `UPDATE clip_jobs SET status='done',output_path=$2 WHERE id=$1`, id, rel)
	if kind == "reel" {
		root := a.Cfg.MediaRoot
		// تصویر شاخص از میانه ثانیه اول (برای کلیپ کوتاه، از نیمه)
		cov := fmt.Sprintf("clips/clip-%d.jpg", id)
		coverURL := ""
		at := fmt.Sprintf("%.1f", minF(1, (end-start)/2))
		if run("-ss", at, "-i", out, "-frames:v", "1", "-vf", "scale=540:-2", filepath.Join(root, cov)) == nil {
			coverURL = a.Cfg.MediaBaseURL + "/" + cov
		}
		// نسخه سبک ۷۲۰p برای اینترنت ضعیف و حالت صرفه‌جویی در داده
		sd := fmt.Sprintf("clips/clip-%d-sd.mp4", id)
		if run("-i", out, "-vf", "scale=720:1280", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p",
			"-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", filepath.Join(root, sd)) != nil {
			sd = ""
		}
		status := "draft"
		if opts.Publish {
			status = "published"
		}
		var reelID int64
		if a.DB.QueryRow(ctx, `INSERT INTO reels(media_id,slug,caption,path,path_sd,duration_sec,cover_url,status,published_at)
VALUES($1,$2,NULLIF($3,''),$4,NULLIF($5,''),$6,NULLIF($7,''),$8,CASE WHEN $8='published' THEN now() END) RETURNING id`,
			mediaID, fmt.Sprintf("r-%d-%s", id, slug), opts.Caption, rel, sd, float32(end-start), coverURL, status).Scan(&reelID) == nil && opts.Publish && opts.Notify {
			a.RDB.RPush(ctx, "queue:notify:reel", reelID)
		}
	}
	return nil
}

func minF(a, b float64) float64 {
	if a < b {
		return a
	}
	return b
}

func flushReelViews(ctx context.Context, a *app.App) {
	for range time.Tick(45 * time.Second) {
		iter := a.RDB.Scan(ctx, 0, "rviews:*", 500).Iterator()
		for iter.Next(ctx) {
			key := iter.Val()
			n, err := a.RDB.GetDel(ctx, key).Int64()
			if err != nil || n == 0 {
				continue
			}
			id, _ := strconv.ParseInt(strings.TrimPrefix(key, "rviews:"), 10, 64)
			a.DB.Exec(ctx, `UPDATE reels SET views=views+$2 WHERE id=$1`, id, n)
		}
	}
}

// ---------- پیش‌نویس سئو و برچسب با هوش مصنوعی (فقط پیشنهاد؛ نیازمند تأیید مدیر) ----------

func suggestMeta(ctx context.Context, a *app.App, id int64) error {
	if a.Cfg.AIBaseURL == "" {
		return nil
	}
	var title, artist, lyr string
	if err := a.DB.QueryRow(ctx, `SELECT m.title,COALESCE(ar.name,''),COALESCE((SELECT plain FROM lyrics WHERE media_id=m.id),'')
FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id WHERE m.id=$1`, id).Scan(&title, &artist, &lyr); err != nil {
		return err
	}
	if len([]rune(lyr)) > 4000 {
		lyr = string([]rune(lyr)[:4000])
	}
	system := "تو دستیار سردبیر یک آرشیو مذهبی هستی. فقط بر اساس متن داده‌شده پیشنهاد بده و فقط JSON معتبر برگردان با کلیدهای: " +
		"seo_title, meta_description, tags (آرایه), hashtags (آرایه), summary, suggested_style, suggested_occasion, caption. " +
		"نام شاعر یا مداح یا اطلاعات تاریخی را حدس نزن؛ اگر مطمئن نیستی مقدار را خالی بگذار."
	body, _ := json.Marshal(map[string]any{
		"model": a.Cfg.AIChatModel, "temperature": 0.2, "response_format": map[string]string{"type": "json_object"},
		"messages": []map[string]string{{"role": "system", "content": system},
			{"role": "user", "content": fmt.Sprintf("عنوان: %s\nمداح ثبت‌شده: %s\nمتن:\n%s", title, artist, lyr)}},
	})
	req, _ := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(a.Cfg.AIBaseURL, "/")+"/chat/completions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if a.Cfg.AIKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.AIKey)
	}
	resp, err := httpc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var out struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if resp.StatusCode != 200 || json.Unmarshal(raw, &out) != nil || len(out.Choices) == 0 || !json.Valid([]byte(out.Choices[0].Message.Content)) {
		return fmt.Errorf("پاسخ نامعتبر از AI (%d)", resp.StatusCode)
	}
	_, err = a.DB.Exec(ctx, `INSERT INTO ai_drafts(media_id,draft) VALUES($1,$2::jsonb) ON CONFLICT (media_id) DO UPDATE SET draft=EXCLUDED.draft,created_at=now()`, id, out.Choices[0].Message.Content)
	return err
}
