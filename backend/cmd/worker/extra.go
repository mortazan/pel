package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"plan3/internal/app"
)

var httpc = &http.Client{Timeout: 10 * time.Minute}

// ---------- انتشار خودکار ----------

func publisherLoop(ctx context.Context, a *app.App) {
	for range time.Tick(15 * time.Second) {
		rows, err := a.DB.Query(ctx, `UPDATE publish_jobs SET status='sending', attempts=attempts+1 WHERE id IN
(SELECT id FROM publish_jobs WHERE status IN ('pending','retry') AND scheduled_at<=now() ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED)
RETURNING id,media_id,platform,COALESCE(caption,''),attempts`)
		if err != nil {
			continue
		}
		type job struct {
			id, mid  int64
			platform string
			caption  string
			attempts int
		}
		var jobs []job
		for rows.Next() {
			var j job
			if rows.Scan(&j.id, &j.mid, &j.platform, &j.caption, &j.attempts) == nil {
				jobs = append(jobs, j)
			}
		}
		rows.Close()
		for _, j := range jobs {
			var slug, title string
			a.DB.QueryRow(ctx, `SELECT slug,title FROM media WHERE id=$1`, j.mid).Scan(&slug, &title)
			link := fmt.Sprintf("%s/m/%s", a.Cfg.SiteURL, slug)
			switch j.platform {
			case "telegram":
				if err := sendTelegram(a, j.caption, title, link); err != nil {
					st := "retry"
					if j.attempts >= 3 {
						st = "failed"
					}
					a.DB.Exec(ctx, `UPDATE publish_jobs SET status=$2,error=$3 WHERE id=$1`, j.id, st, err.Error())
				} else {
					a.DB.Exec(ctx, `UPDATE publish_jobs SET status='done',result_url=$2,error=NULL WHERE id=$1`, j.id, link)
				}
			default:
				a.DB.Exec(ctx, `UPDATE publish_jobs SET status='manual',error=$2 WHERE id=$1`, j.id,
					"اتصال API رسمی این پلتفرم هنوز پیاده‌سازی نشده؛ خروجی آماده برای انتشار دستی است")
			}
		}
	}
}

func sendTelegram(a *app.App, caption, title, link string) error {
	if a.Cfg.TelegramToken == "" || a.Cfg.TelegramChat == "" {
		return fmt.Errorf("TELEGRAM_BOT_TOKEN یا TELEGRAM_CHAT_ID تنظیم نشده")
	}
	text := strings.TrimSpace(caption)
	if text == "" {
		text = title
	}
	text += "\n" + link
	resp, err := httpc.PostForm("https://api.telegram.org/bot"+a.Cfg.TelegramToken+"/sendMessage",
		url.Values{"chat_id": {a.Cfg.TelegramChat}, "text": {text}})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 500))
		return fmt.Errorf("telegram %d: %s", resp.StatusCode, string(b))
	}
	return nil
}

// ---------- رونویسی خودکار (API سازگار با OpenAI Whisper) ----------

func lrcTime(t float64) string {
	return fmt.Sprintf("[%02d:%05.2f]", int(t)/60, t-float64(int(t)/60*60))
}

func transcribe(ctx context.Context, a *app.App, id int64) error {
	if a.Cfg.AIBaseURL == "" {
		return nil
	}
	var src string
	if err := a.DB.QueryRow(ctx, `SELECT source_path FROM media WHERE id=$1`, id).Scan(&src); err != nil {
		return err
	}
	tmp := filepath.Join(os.TempDir(), fmt.Sprintf("tr-%d.mp3", id))
	defer os.Remove(tmp)
	if err := run("-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", tmp); err != nil {
		return err
	}
	f, err := os.Open(tmp)
	if err != nil {
		return err
	}
	defer f.Close()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", "audio.mp3")
	io.Copy(fw, f)
	mw.WriteField("model", a.Cfg.AIModel)
	mw.WriteField("response_format", "verbose_json")
	mw.WriteField("language", a.Cfg.AILang)
	mw.Close()
	req, _ := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(a.Cfg.AIBaseURL, "/")+"/audio/transcriptions", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if a.Cfg.AIKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.AIKey)
	}
	resp, err := httpc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 {
		return fmt.Errorf("ai %d: %s", resp.StatusCode, string(body))
	}
	var res struct {
		Segments []struct {
			Start float64 `json:"start"`
			Text  string  `json:"text"`
		} `json:"segments"`
	}
	if err := json.Unmarshal(body, &res); err != nil {
		return err
	}
	var lrc, plain strings.Builder
	for _, s := range res.Segments {
		t := strings.TrimSpace(s.Text)
		if t == "" {
			continue
		}
		lrc.WriteString(lrcTime(s.Start) + t + "\n")
		plain.WriteString(t + "\n")
	}
	// فقط پیش‌نویس خودکار قبلی جایگزین می‌شود؛ متنی که مدیر از پنل ذخیره کرده (حتی بدون تیک «بازبینی شد») دست نمی‌خورد.
	_, err = a.DB.Exec(ctx, `INSERT INTO lyrics(media_id,plain,lrc,needs_review) VALUES($1,$2,$3,true)
ON CONFLICT (media_id) DO UPDATE SET plain=EXCLUDED.plain,lrc=EXCLUDED.lrc,needs_review=true,updated_at=now() WHERE lyrics.needs_review=true AND NOT lyrics.manual`,
		id, plain.String(), lrc.String())
	if err == nil {
		log.Println("transcribed media", id)
	}
	return err
}
