package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type clipIn struct {
	Slug     string  `json:"slug"`
	Kind     string  `json:"kind"`
	Start    float64 `json:"start_sec"`
	End      float64 `json:"end_sec"`
	Lyrics   bool    `json:"lyrics"`
	Waveform bool    `json:"waveform"`
	Caption  string  `json:"caption"`
	Publish  bool    `json:"publish"`
	Notify   bool    `json:"notify"`
}

func (a *App) queueClip(r *http.Request, userID int64, in clipIn) (int64, error) {
	mid, ok := a.mediaIDBySlug(r.Context(), in.Slug)
	if !ok {
		return 0, fmt.Errorf("اثر یافت نشد")
	}
	opts, _ := json.Marshal(map[string]any{"lyrics": in.Lyrics, "waveform": in.Waveform, "caption": in.Caption, "publish": in.Publish, "notify": in.Notify})
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO clip_jobs(user_id,media_id,kind,start_sec,end_sec,options) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id`,
		userID, mid, in.Kind, in.Start, in.End, string(opts)).Scan(&id)
	if err != nil {
		return 0, err
	}
	a.RDB.LPush(r.Context(), "queue:clip", strconv.FormatInt(id, 10))
	return id, nil
}

// CreateClip استوری ویدئویی یا زنگ موبایل از بخشی از اثر می‌سازد.
func (a *App) CreateClip(w http.ResponseWriter, r *http.Request) {
	var in clipIn
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	maxDur := map[string]float64{"story": 60, "ringtone": 40}[in.Kind]
	d := in.End - in.Start
	if maxDur == 0 || in.Start < 0 || d < 1 || d > maxDur {
		httpErr(w, 400, "نوع نامعتبر یا بازه زمانی خارج از حد مجاز است (استوری تا ۶۰ ثانیه، زنگ تا ۴۰ ثانیه)")
		return
	}
	if !a.rateLimit(r.Context(), "clip:"+strconv.FormatInt(uid(r), 10), 10, time.Hour) {
		httpErr(w, 429, "سقف ساخت کلیپ در ساعت پر شده است")
		return
	}
	id, err := a.queueClip(r, uid(r), in)
	if err != nil {
		httpErr(w, 400, err.Error())
		return
	}
	writeJSON(w, 202, map[string]int64{"id": id})
}

func (a *App) GetClip(w http.ResponseWriter, r *http.Request) {
	var status, out, e string
	err := a.DB.QueryRow(r.Context(), `SELECT status,COALESCE(output_path,''),COALESCE(error,'') FROM clip_jobs WHERE id=$1 AND user_id=$2`, pid(r, "id"), uid(r)).Scan(&status, &out, &e)
	if err != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	resp := map[string]string{"status": status}
	if out != "" {
		resp["url"] = a.Cfg.MediaBaseURL + "/" + out
	}
	if status == "failed" {
		resp["error"] = "ساخت کلیپ ناموفق بود"
	}
	writeJSON(w, 200, resp)
}

// ---------- ریلز ----------

func (a *App) AdminCreateReel(w http.ResponseWriter, r *http.Request) {
	var in clipIn
	if !decode(r, &in) || in.End-in.Start < 3 || in.End-in.Start > 90 {
		httpErr(w, 400, "بازه ریلز باید بین ۳ تا ۹۰ ثانیه باشد")
		return
	}
	in.Kind = "reel"
	id, err := a.queueClip(r, uid(r), in)
	if err != nil {
		httpErr(w, 400, err.Error())
		return
	}
	writeJSON(w, 202, map[string]int64{"clip_id": id})
}

func (a *App) AdminPublishReel(w http.ResponseWriter, r *http.Request) {
	var first bool
	a.DB.QueryRow(r.Context(), `SELECT published_at IS NULL FROM reels WHERE id=$1`, pid(r, "id")).Scan(&first)
	tag, _ := a.DB.Exec(r.Context(), `UPDATE reels SET status='published', published_at=COALESCE(published_at, now()) WHERE id=$1`, pid(r, "id"))
	if tag.RowsAffected() == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	// اعلان فقط برای اولین انتشار و در صورت نخواستن (notify=0) ارسال نمی‌شود
	if first && r.URL.Query().Get("notify") != "0" {
		a.RDB.RPush(r.Context(), "queue:notify:reel", pid(r, "id"))
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminUnpublishReel(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `UPDATE reels SET status='draft' WHERE id=$1`, pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminUpdateReel(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Caption string `json:"caption"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE reels SET caption=NULLIF($2,'') WHERE id=$1`, pid(r, "id"), clip(cleanText(in.Caption), 300))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// AdminDeleteReel ریلز و فایل‌های آن را حذف می‌کند (حذف فایل در حد توان؛ خطا نادیده گرفته می‌شود).
func (a *App) AdminDeleteReel(w http.ResponseWriter, r *http.Request) {
	var path, sd, cover string
	err := a.DB.QueryRow(r.Context(), `DELETE FROM reels WHERE id=$1 RETURNING path,COALESCE(path_sd,''),COALESCE(cover_url,'')`, pid(r, "id")).Scan(&path, &sd, &cover)
	if err != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.DB.Exec(r.Context(), `DELETE FROM likes WHERE target_type='reel' AND target_id=$1`, pid(r, "id"))
	a.DB.Exec(r.Context(), `DELETE FROM reports WHERE target_type='reel' AND target_id=$1`, pid(r, "id"))
	root := filepath.Clean(a.Cfg.MediaRoot)
	rm := func(rel string) {
		rel = strings.TrimPrefix(rel, a.Cfg.MediaBaseURL)
		p := filepath.Clean(filepath.Join(root, rel))
		if rel != "" && strings.HasPrefix(p, root+string(os.PathSeparator)) && strings.Contains(p, string(os.PathSeparator)+"clips"+string(os.PathSeparator)) {
			os.Remove(p)
		}
	}
	rm(path); rm(sd); rm(cover)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

const reelCols = `r.id,r.slug,COALESCE(r.caption,'') AS caption,r.path,COALESCE(r.path_sd,'') AS path_sd,COALESCE(r.cover_url,'') AS cover_url,
COALESCE(r.duration_sec,0) AS duration_sec,r.views,m.id AS media_id,m.kind AS media_kind,COALESCE(m.duration_sec,0) AS media_duration,m.slug AS media_slug,m.title AS media_title,
COALESCE(a.name,'') AS artist,COALESCE(a.slug,'') AS artist_slug,COALESCE(a.id,0) AS artist_id,
(SELECT count(*) FROM likes l WHERE l.target_type='reel' AND l.target_id=r.id) AS likes,
EXISTS(SELECT 1 FROM likes l WHERE l.target_type='reel' AND l.target_id=r.id AND l.user_id=$1) AS liked`

func (a *App) reelURLs(rows []map[string]any) {
	for _, x := range rows {
		x["video_url"] = a.Cfg.MediaBaseURL + "/" + fmt.Sprint(x["path"])
		if sd := fmt.Sprint(x["path_sd"]); sd != "" {
			x["video_url_sd"] = a.Cfg.MediaBaseURL + "/" + sd
		} else {
			x["video_url_sd"] = ""
		}
		delete(x, "path")
		delete(x, "path_sd")
	}
}

const reelsPage = 12

// Reels فهرست ریلز با صفحه‌بندی: تازه‌ترین و دنبال‌شده‌ها با cursor شناسه، محبوب‌ترین با cursor ردیف (offset).
func (a *App) Reels(w http.ResponseWriter, r *http.Request) {
	ctx, q, u := r.Context(), r.URL.Query(), optUID(r)
	tab := q.Get("tab")
	w.Header().Set("Vary", "Cookie")
	if u > 0 {
		w.Header().Set("Cache-Control", "private, no-store")
	} else {
		w.Header().Set("Cache-Control", "public, s-maxage=30")
	}
	if tab == "followed" && u == 0 {
		writeJSON(w, 200, map[string]any{"items": []any{}, "next_cursor": nil, "need_login": true})
		return
	}
	if tab == "foryou" {
		a.reelsForYou(w, r, u)
		return
	}
	args := []any{u}
	sql := `SELECT ` + reelCols + ` FROM reels r JOIN media m ON m.id=r.media_id LEFT JOIN artists a ON a.id=m.artist_id WHERE r.status='published' AND NOT EXISTS (SELECT 1 FROM media_feedback x WHERE x.user_id=$1 AND x.media_id=r.media_id AND x.value=-1)`
	if ex := q.Get("exclude"); ex != "" {
		args = append(args, ex)
		sql += fmt.Sprintf(" AND r.slug<>$%d", len(args))
	}
	if tab == "followed" {
		sql += " AND m.artist_id IN (SELECT target_id FROM follows WHERE user_id=$1 AND target_type='artist')"
	}
	cur, _ := strconv.ParseInt(q.Get("cursor"), 10, 64)
	if tab == "popular" {
		sql += fmt.Sprintf(" ORDER BY r.views DESC, r.id DESC LIMIT %d OFFSET %d", reelsPage+1, max64(cur, 0))
	} else {
		if cur > 0 {
			args = append(args, cur)
			sql += fmt.Sprintf(" AND r.id<$%d", len(args))
		}
		sql += fmt.Sprintf(" ORDER BY r.id DESC LIMIT %d", reelsPage+1)
	}
	rows, err := a.rowsJSON(ctx, sql, args...)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var next any
	if len(rows) > reelsPage {
		rows = rows[:reelsPage]
		if tab == "popular" {
			next = max64(cur, 0) + reelsPage
		} else {
			next = rows[reelsPage-1]["id"]
		}
	}
	a.reelURLs(rows)
	writeJSON(w, 200, map[string]any{"items": rows, "next_cursor": next})
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

func (a *App) ReelGet(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT `+reelCols+` FROM reels r JOIN media m ON m.id=r.media_id LEFT JOIN artists a ON a.id=m.artist_id
WHERE r.slug=$2 AND r.status='published'`, optUID(r), chi.URLParam(r, "slug"))
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.reelURLs(rows)
	w.Header().Set("Vary", "Cookie")
	if optUID(r) > 0 {
		w.Header().Set("Cache-Control", "private, no-store")
	} else {
		w.Header().Set("Cache-Control", "public, s-maxage=60")
	}
	writeJSON(w, 200, rows[0])
}
