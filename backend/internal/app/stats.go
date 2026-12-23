package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// آمار بازدید روزانه: شمارش لحظه‌ای در Redis و انتقال دوره‌ای (هر ۳۰ ثانیه، با worker) به دیتابیس.
// روز بر پایه وقت تهران حساب می‌شود.
const Schema22 = `
CREATE TABLE IF NOT EXISTS visit_daily (day DATE PRIMARY KEY, pageviews INT NOT NULL DEFAULT 0, visitors INT NOT NULL DEFAULT 0,
  mobile INT NOT NULL DEFAULT 0, desktop INT NOT NULL DEFAULT 0, plays INT NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS visit_pages (day DATE NOT NULL, path TEXT NOT NULL, views INT NOT NULL DEFAULT 0, PRIMARY KEY (day, path));
CREATE TABLE IF NOT EXISTS visit_sources (day DATE NOT NULL, source TEXT NOT NULL, views INT NOT NULL DEFAULT 0, PRIMARY KEY (day, source));
CREATE TABLE IF NOT EXISTS play_daily (day DATE NOT NULL, media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE, plays INT NOT NULL DEFAULT 0, PRIMARY KEY (day, media_id));
CREATE INDEX IF NOT EXISTS ix_play_daily_media ON play_daily (media_id, day DESC);
`


func statDay(t time.Time) string { return t.In(tehran).Format("2006-01-02") }

// ثبت شمارش پخش در آمار روزانه (از PlayEvent صدا زده می‌شود)
func (a *App) countPlayDaily(ctx context.Context, mediaID int64) {
	d := statDay(time.Now())
	p := a.RDB.Pipeline()
	p.HIncrBy(ctx, "st:play:"+d, strconv.FormatInt(mediaID, 10), 1)
	p.Expire(ctx, "st:play:"+d, 72*time.Hour)
	p.Exec(ctx)
}

func refSource(ref, host string) string {
	if ref == "" {
		return "direct"
	}
	u, err := url.Parse(ref)
	if err != nil || u.Host == "" {
		return "direct"
	}
	h := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	if h == strings.TrimPrefix(strings.ToLower(strings.Split(host, ":")[0]), "www.") {
		return "internal"
	}
	switch {
	case strings.Contains(h, "google."), strings.Contains(h, "bing."), strings.Contains(h, "yandex."), strings.Contains(h, "duckduckgo"):
		return "search"
	case strings.Contains(h, "t.me"), strings.Contains(h, "telegram"):
		return "telegram"
	case strings.Contains(h, "instagram"):
		return "instagram"
	case strings.Contains(h, "eitaa"), strings.Contains(h, "rubika"), strings.Contains(h, "bale."), strings.Contains(h, "splus"):
		return "messenger"
	}
	if len(h) > 60 {
		h = h[:60]
	}
	return h
}

// VisitEvent بازدید یک صفحه از سایت عمومی را می‌شمارد. سبک است و چیزی جز شمارنده نمی‌سازد.
func (a *App) VisitEvent(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Path   string `json:"path"`
		Ref    string `json:"ref"`
		VID    string `json:"vid"`
		Mobile bool   `json:"mobile"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil || !strings.HasPrefix(in.Path, "/") {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	path := in.Path
	if i := strings.IndexAny(path, "?#"); i >= 0 {
		path = path[:i]
	}
	if strings.HasPrefix(path, "/admin") || strings.HasPrefix(path, "/api") {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if len(path) > 160 {
		path = path[:160]
	}
	vid := in.VID
	if vid == "" || len(vid) > 64 {
		vid = clientIP(r) + "|" + r.UserAgent()
	}
	ctx := r.Context()
	d := statDay(time.Now())
	dev := "desktop"
	if in.Mobile {
		dev = "mobile"
	}
	ttl := 72 * time.Hour
	p := a.RDB.Pipeline()
	p.HIncrBy(ctx, "st:visit:"+d, "pv", 1)
	p.HIncrBy(ctx, "st:visit:"+d, dev, 1)
	p.HIncrBy(ctx, "st:page:"+d, path, 1)
	if src := refSource(in.Ref, r.Host); src != "internal" {
		p.HIncrBy(ctx, "st:src:"+d, src, 1)
		p.Expire(ctx, "st:src:"+d, ttl)
	}
	p.PFAdd(ctx, "st:uv:"+d, vid)
	p.Expire(ctx, "st:visit:"+d, ttl)
	p.Expire(ctx, "st:page:"+d, ttl)
	p.Expire(ctx, "st:uv:"+d, ttl)
	p.Exec(ctx)
	w.WriteHeader(http.StatusNoContent)
}

// takeHash یک هش را به‌صورت اتمی برمی‌دارد (تغییر نام و سپس خواندن) تا شمارش‌ها دوبار حساب نشوند.
func (a *App) takeHash(ctx context.Context, key string) map[string]string {
	tmp := "st:flush:" + key + ":" + strconv.FormatInt(time.Now().UnixNano(), 36)
	if err := a.RDB.Rename(ctx, key, tmp).Err(); err != nil {
		return nil
	}
	m, _ := a.RDB.HGetAll(ctx, tmp).Result()
	a.RDB.Del(ctx, tmp)
	return m
}

// FlushStats شمارنده‌های روزانه را به دیتابیس منتقل می‌کند (worker هر ۳۰ ثانیه صدا می‌زند).
func (a *App) FlushStats(ctx context.Context) {
	now := time.Now()
	for _, d := range []string{statDay(now.Add(-24 * time.Hour)), statDay(now)} {
		if m := a.takeHash(ctx, "st:visit:"+d); m != nil {
			pv, _ := strconv.Atoi(m["pv"])
			mob, _ := strconv.Atoi(m["mobile"])
			desk, _ := strconv.Atoi(m["desktop"])
			a.DB.Exec(ctx, `INSERT INTO visit_daily(day,pageviews,mobile,desktop) VALUES($1,$2,$3,$4)
ON CONFLICT (day) DO UPDATE SET pageviews=visit_daily.pageviews+EXCLUDED.pageviews, mobile=visit_daily.mobile+EXCLUDED.mobile, desktop=visit_daily.desktop+EXCLUDED.desktop`, d, pv, mob, desk)
		}
		if n, err := a.RDB.PFCount(ctx, "st:uv:"+d).Result(); err == nil && n > 0 {
			a.DB.Exec(ctx, `INSERT INTO visit_daily(day,visitors) VALUES($1,$2) ON CONFLICT (day) DO UPDATE SET visitors=GREATEST(visit_daily.visitors,EXCLUDED.visitors)`, d, n)
		}
		for k, v := range a.takeHash(ctx, "st:page:"+d) {
			n, _ := strconv.Atoi(v)
			a.DB.Exec(ctx, `INSERT INTO visit_pages(day,path,views) VALUES($1,$2,$3) ON CONFLICT (day,path) DO UPDATE SET views=visit_pages.views+EXCLUDED.views`, d, k, n)
		}
		for k, v := range a.takeHash(ctx, "st:src:"+d) {
			n, _ := strconv.Atoi(v)
			a.DB.Exec(ctx, `INSERT INTO visit_sources(day,source,views) VALUES($1,$2,$3) ON CONFLICT (day,source) DO UPDATE SET views=visit_sources.views+EXCLUDED.views`, d, k, n)
		}
		total := 0
		for k, v := range a.takeHash(ctx, "st:play:"+d) {
			n, _ := strconv.Atoi(v)
			id, _ := strconv.ParseInt(k, 10, 64)
			if id == 0 || n == 0 {
				continue
			}
			total += n
			a.DB.Exec(ctx, `INSERT INTO play_daily(day,media_id,plays) SELECT $1,$2,$3 WHERE EXISTS (SELECT 1 FROM media WHERE id=$2)
ON CONFLICT (day,media_id) DO UPDATE SET plays=play_daily.plays+EXCLUDED.plays`, d, id, n)
		}
		if total > 0 {
			a.DB.Exec(ctx, `INSERT INTO visit_daily(day,plays) VALUES($1,$2) ON CONFLICT (day) DO UPDATE SET plays=visit_daily.plays+EXCLUDED.plays`, d, total)
		}
	}
}

// AdminVisitStats آمار دقیق بازدید برای داشبورد: روند روزانه، جمع‌ها، صفحه‌ها، منابع ورود و آثار پرپخش.
func (a *App) AdminVisitStats(w http.ResponseWriter, r *http.Request) {
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	if days <= 0 || days > 365 {
		days = 30
	}
	ctx := r.Context()
	// قبل از گزارش، شمارنده‌های همین لحظه هم منتقل شوند تا عدد امروز تازه باشد
	a.FlushStats(ctx)
	now := time.Now()
	from := statDay(now.AddDate(0, 0, -(days - 1)))
	today := statDay(now)
	out := map[string]any{"days": days, "today": today}
	series, err := a.rowsJSON(ctx, `SELECT to_char(g.d,'YYYY-MM-DD') AS day, COALESCE(v.pageviews,0) AS pageviews, COALESCE(v.visitors,0) AS visitors, COALESCE(v.plays,0) AS plays
FROM generate_series($1::date,$2::date,'1 day') g(d) LEFT JOIN visit_daily v ON v.day=g.d ORDER BY g.d`, from, today)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	out["series"] = series
	sum, _ := a.rowsJSON(ctx, `SELECT
COALESCE((SELECT pageviews FROM visit_daily WHERE day=$1),0) AS pv_today,
COALESCE((SELECT visitors FROM visit_daily WHERE day=$1),0) AS uv_today,
COALESCE((SELECT plays FROM visit_daily WHERE day=$1),0) AS plays_today,
COALESCE((SELECT pageviews FROM visit_daily WHERE day=$1::date-1),0) AS pv_yesterday,
COALESCE((SELECT visitors FROM visit_daily WHERE day=$1::date-1),0) AS uv_yesterday,
COALESCE((SELECT sum(pageviews) FROM visit_daily WHERE day>$1::date-7),0) AS pv_7,
COALESCE((SELECT sum(visitors) FROM visit_daily WHERE day>$1::date-7),0) AS uv_7,
COALESCE((SELECT sum(pageviews) FROM visit_daily WHERE day>=$2::date),0) AS pv_range,
COALESCE((SELECT sum(visitors) FROM visit_daily WHERE day>=$2::date),0) AS uv_range,
COALESCE((SELECT sum(plays) FROM visit_daily WHERE day>=$2::date),0) AS plays_range,
COALESCE((SELECT sum(mobile) FROM visit_daily WHERE day>=$2::date),0) AS mobile,
COALESCE((SELECT sum(desktop) FROM visit_daily WHERE day>=$2::date),0) AS desktop,
(SELECT COALESCE(sum(views),0) FROM media) AS views_all`, today, from)
	if len(sum) > 0 {
		out["summary"] = sum[0]
	}
	out["pages"], _ = a.rowsJSON(ctx, `SELECT path, sum(views) AS views FROM visit_pages WHERE day>=$1 GROUP BY path ORDER BY 2 DESC LIMIT 15`, from)
	out["sources"], _ = a.rowsJSON(ctx, `SELECT source, sum(views) AS views FROM visit_sources WHERE day>=$1 GROUP BY source ORDER BY 2 DESC LIMIT 10`, from)
	out["media"], _ = a.rowsJSON(ctx, `SELECT m.id, m.slug, m.title, m.kind, COALESCE(m.cover_url,'') AS cover_url, COALESCE(ar.name,'') AS artist, sum(p.plays) AS plays, m.views
FROM play_daily p JOIN media m ON m.id=p.media_id LEFT JOIN artists ar ON ar.id=m.artist_id WHERE p.day>=$1 GROUP BY m.id, ar.name ORDER BY plays DESC LIMIT 10`, from)
	out["kinds"], _ = a.rowsJSON(ctx, `SELECT m.kind, sum(p.plays) AS plays FROM play_daily p JOIN media m ON m.id=p.media_id WHERE p.day>=$1 GROUP BY m.kind`, from)
	writeJSON(w, 200, out)
}
