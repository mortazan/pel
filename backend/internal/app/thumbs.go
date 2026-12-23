package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"
)

// ThumbInfo اطلاعات تصاویر پیش‌نمایش نوار زمان (Sprite): هر ورق جدولی cols×rows از کادرهاست
// که هر کادر مربوط به interval ثانیه است.
type ThumbInfo struct {
	Interval int      `json:"interval"`
	Cols     int      `json:"cols"`
	Rows     int      `json:"rows"`
	W        int      `json:"w"`
	H        int      `json:"h"`
	Count    int      `json:"count"`
	Sheets   []string `json:"sheets"`
}

type thumbMeta struct {
	Interval int   `json:"interval"`
	Cols     int   `json:"cols"`
	Rows     int   `json:"rows"`
	W        int   `json:"w"`
	H        int   `json:"h"`
	Count    int   `json:"count"`
	Sheets   int   `json:"sheets"`
	Ver      int64 `json:"ver"`
}

func (a *App) thumbsOf(ctx context.Context, id int64, slug string) *ThumbInfo {
	var raw []byte
	if a.DB.QueryRow(ctx, `SELECT thumbs FROM media WHERE id=$1 AND thumbs IS NOT NULL`, id).Scan(&raw) != nil {
		return nil
	}
	var m thumbMeta
	if json.Unmarshal(raw, &m) != nil || m.Sheets < 1 || m.Interval < 1 || m.W < 1 || m.H < 1 {
		return nil
	}
	t := &ThumbInfo{Interval: m.Interval, Cols: m.Cols, Rows: m.Rows, W: m.W, H: m.H, Count: m.Count}
	for i := 1; i <= m.Sheets; i++ {
		t.Sheets = append(t.Sheets, fmt.Sprintf("%s/hls/%s/thumbs/sheet_%03d.jpg?v=%d", a.Cfg.MediaBaseURL, slug, i, m.Ver))
	}
	return t
}

const thumbsQueued = "thumbs:queued"

// EnqueueThumbs شناسه‌ها را (بدون تکرار) در صف ساخت پیش‌نمایش می‌گذارد و تعداد افزوده‌شده را برمی‌گرداند.
func (a *App) EnqueueThumbs(ctx context.Context, ids []int64) int {
	n := 0
	for _, id := range ids {
		if added, _ := a.RDB.SAdd(ctx, thumbsQueued, id).Result(); added == 1 {
			a.RDB.LPush(ctx, "queue:thumbs", strconv.FormatInt(id, 10))
			n++
		}
	}
	a.RDB.Expire(ctx, thumbsQueued, 12*time.Hour)
	return n
}

// RegenThumbs ساخت دوباره پیش‌نمایش یک ویدئو.
func (a *App) RegenThumbs(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var kind, hls string
	if a.DB.QueryRow(r.Context(), `SELECT kind,COALESCE(hls_path,'') FROM media WHERE id=$1`, id).Scan(&kind, &hls) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	if kind != "video" || hls == "" {
		httpErr(w, 400, "فقط ویدئوهای پردازش‌شده پیش‌نمایش دارند")
		return
	}
	n := a.EnqueueThumbs(r.Context(), []int64{id})
	writeJSON(w, 202, map[string]int{"queued": n})
}

// BackfillThumbs برای همه ویدئوهای بدون پیش‌نمایش کار می‌سازد (دسته‌های ۵۰۰۰تایی).
func (a *App) BackfillThumbs(w http.ResponseWriter, r *http.Request) {
	rows, err := a.DB.Query(r.Context(), `SELECT id FROM media WHERE kind='video' AND hls_path IS NOT NULL AND thumbs IS NULL ORDER BY id LIMIT 5000`)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	writeJSON(w, 202, map[string]int{"found": len(ids), "queued": a.EnqueueThumbs(r.Context(), ids)})
}
