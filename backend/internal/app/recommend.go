package app

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// «پیشنهاد برای شما»: پیشنهاد مبتنی بر محتوا از روی نشانه‌های کاربر
// (دوست دارم/ندارم، علاقه‌مندی، لایک، تاریخچه پخش، دنبال‌شده‌ها) روی مداح، هیئت، شاعر و موضوع.
// نتیجه ۱۰ دقیقه در Redis نگه داشته می‌شود تا صفحه‌بندی ثابت و ارزان بماند.

const recPoolSize = 96

type recItem struct {
	ID         int64   `json:"id"`
	Slug       string  `json:"slug"`
	Title      string  `json:"title"`
	Kind       string  `json:"kind"`
	CoverURL   string  `json:"cover_url"`
	DurationS  int     `json:"duration_sec"`
	Views      int64   `json:"views"`
	Artist     string  `json:"artist"`
	ArtistSlug string  `json:"artist_slug"`
	Reason     string  `json:"reason"`
	Score      float64 `json:"-"`
}

type recPack struct {
	V            int64     `json:"v"`
	S            int64     `json:"s"`
	Personalized bool      `json:"p"`
	Items        []recItem `json:"items"`
}

type recCand struct {
	recItem
	ArtistID, HayatID, PoetID int64
	Cats                      []int64
	Age                       float64
	best                      string
}

type recAff map[string]float64

func affKey(t string, id int64) string { return t + ":" + strconv.FormatInt(id, 10) }

// affVal اثر نشانه‌ها را نرم می‌کند تا یک مداح پرتکرار همه چیز را نگیرد.
func affVal(x float64) float64 {
	if x >= 0 {
		return math.Log1p(x)
	}
	return -1.5 * math.Log1p(-x) // «دوست ندارم» سنگین‌تر از «دوست دارم» اثر می‌گذارد
}

const recAffSQL = `WITH sig AS (
  SELECT media_id, CASE WHEN value=1 THEN 5.0 ELSE -2.0 END AS w FROM media_feedback WHERE user_id=$1
  UNION ALL SELECT media_id, 4.0 FROM favorites WHERE user_id=$1
  UNION ALL SELECT target_id, 3.0 FROM likes WHERE user_id=$1 AND target_type='media'
  UNION ALL SELECT r.media_id, 3.0 FROM likes l JOIN reels r ON r.id=l.target_id WHERE l.user_id=$1 AND l.target_type='reel'
/*LEARN*/
), s AS (SELECT media_id, SUM(w) AS w FROM sig GROUP BY media_id)
SELECT 'a'::text AS t, m.artist_id AS i, SUM(s.w)::float8 AS w FROM s JOIN media m ON m.id=s.media_id WHERE m.artist_id IS NOT NULL GROUP BY m.artist_id
UNION ALL SELECT 'h', m.hayat_id, SUM(s.w)::float8 FROM s JOIN media m ON m.id=s.media_id WHERE m.hayat_id IS NOT NULL GROUP BY m.hayat_id
UNION ALL SELECT 'p', l.poet_id, SUM(s.w)::float8 FROM s JOIN lyrics l ON l.media_id=s.media_id WHERE l.poet_id IS NOT NULL GROUP BY l.poet_id
UNION ALL SELECT 'c', mc.category_id, SUM(s.w)::float8 FROM s JOIN media_categories mc ON mc.media_id=s.media_id GROUP BY mc.category_id
UNION ALL SELECT CASE target_type WHEN 'artist' THEN 'a' WHEN 'hayat' THEN 'h' WHEN 'poet' THEN 'p' ELSE 'c' END, target_id, 4.0::float8 FROM follows WHERE user_id=$1`

// نشانه‌های رفتاری (تماشای ریلز و تاریخچه پخش)؛ با خاموش‌کردن «یادگیری» در تنظیمات حذف می‌شوند.
const recLearnSQL = `  UNION ALL SELECT media_id, w FROM (SELECT r.media_id, CASE WHEN v.completed THEN 1.5 WHEN v.watched_sec >= 3 THEN 0.6 WHEN v.watched_sec < 1.5 THEN -0.4 ELSE 0.0 END AS w
    FROM reel_views v JOIN reels r ON r.id=v.reel_id WHERE v.user_id=$1 AND v.updated_at > now() - interval '90 days' ORDER BY v.updated_at DESC LIMIT 300) rv
  UNION ALL SELECT media_id, 1.0 FROM (SELECT media_id FROM history WHERE user_id=$1 AND played_at > now() - interval '120 days' ORDER BY played_at DESC LIMIT 300) h
`

func (a *App) recAffinity(ctx context.Context, u int64) (recAff, map[string]bool, error) {
	aff := recAff{}
	followed := map[string]bool{}
	if u == 0 {
		return aff, followed, nil
	}
	learn := a.learnOn(ctx, u)
	learnSQL := ""
	if learn {
		learnSQL = recLearnSQL
	}
	rows, err := a.DB.Query(ctx, strings.Replace(recAffSQL, "/*LEARN*/", learnSQL, 1), u)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var t string
		var i int64
		var w float64
		if rows.Scan(&t, &i, &w) == nil {
			aff[affKey(t, i)] += w
		}
	}
	rows.Close()
	fr, err := a.DB.Query(ctx, `SELECT target_type, target_id FROM follows WHERE user_id=$1`, u)
	if err == nil {
		for fr.Next() {
			var t string
			var i int64
			if fr.Scan(&t, &i) == nil {
				k := "c"
				switch t {
				case "artist":
					k = "a"
				case "hayat":
					k = "h"
				case "poet":
					k = "p"
				}
				followed[affKey(k, i)] = true
			}
		}
		fr.Close()
	}
	return aff, followed, nil
}

// topIDs بیشترین علاقه‌های مثبت یک نوع را برمی‌گرداند.
func topIDs(aff recAff, t string, n int) []int64 {
	type kv struct {
		id int64
		v  float64
	}
	var xs []kv
	prefix := t + ":"
	for k, v := range aff {
		if len(k) > len(prefix) && k[:len(prefix)] == prefix && v > 0.5 {
			if id, err := strconv.ParseInt(k[len(prefix):], 10, 64); err == nil {
				xs = append(xs, kv{id, v})
			}
		}
	}
	sort.Slice(xs, func(i, j int) bool { return xs[i].v > xs[j].v })
	out := []int64{}
	for i := 0; i < len(xs) && i < n; i++ {
		out = append(out, xs[i].id)
	}
	return out
}

func scoreCand(c *recCand, aff recAff, u, salt int64) {
	total, bestV := 0.0, 0.0
	use := func(key string, weight float64) {
		raw, ok := aff[key]
		if !ok {
			return
		}
		v := weight * affVal(raw)
		total += v
		if v > bestV {
			bestV, c.best = v, key
		}
	}
	if c.ArtistID > 0 {
		use(affKey("a", c.ArtistID), 1.0)
	}
	if c.HayatID > 0 {
		use(affKey("h", c.HayatID), 0.8)
	}
	if c.PoetID > 0 {
		use(affKey("p", c.PoetID), 0.7)
	}
	cv := []string{}
	for _, id := range c.Cats {
		if _, ok := aff[affKey("c", id)]; ok {
			cv = append(cv, affKey("c", id))
		}
	}
	sort.Slice(cv, func(i, j int) bool { return aff[cv[i]] > aff[cv[j]] })
	for i := 0; i < len(cv) && i < 2; i++ {
		use(cv[i], 0.5)
	}
	pop := 0.15 * math.Log10(1+float64(c.Views))
	fresh := 0.8 * math.Exp(-c.Age/30)
	day := time.Now().Unix() / 86400
	jitter := float64((u*31+c.ID*17+(day+salt)*13)%100) / 100 * 0.4
	c.Score = total + pop + fresh + jitter
}

// pickDiverse بهترین‌ها را برمی‌دارد و برای هر مداح‌ِ تکراری امتیاز را کم می‌کند.
func pickDiverse(cs []*recCand, n int) []*recCand {
	out := make([]*recCand, 0, n)
	used := make([]bool, len(cs))
	cnt := map[int64]int{}
	for len(out) < n {
		bi, bs := -1, -1e18
		for i, c := range cs {
			if used[i] {
				continue
			}
			s := c.Score
			if c.ArtistID > 0 {
				s -= 0.7 * float64(cnt[c.ArtistID])
			}
			if s > bs {
				bi, bs = i, s
			}
		}
		if bi < 0 {
			break
		}
		used[bi] = true
		cnt[cs[bi].ArtistID]++
		out = append(out, cs[bi])
	}
	return out
}

func (a *App) buildRecs(ctx context.Context, u int64, kind string, salt int64) (recPack, error) {
	aff, followed, err := a.recAffinity(ctx, u)
	if err != nil {
		return recPack{}, err
	}
	arts, hays, poets, cats := topIDs(aff, "a", 12), topIDs(aff, "h", 6), topIDs(aff, "p", 6), topIDs(aff, "c", 10)
	personalized := len(arts)+len(hays)+len(poets)+len(cats) > 0
	rows, err := a.DB.Query(ctx, `SELECT DISTINCT c.id FROM (
 SELECT m.id FROM unnest($2::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT id FROM media WHERE status='published' AND artist_id=e.i AND ($6::text='' OR kind=$6::text) ORDER BY id DESC LIMIT 25) m
 UNION ALL SELECT m.id FROM unnest($3::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT id FROM media WHERE status='published' AND hayat_id=e.i AND ($6::text='' OR kind=$6::text) ORDER BY id DESC LIMIT 20) m
 UNION ALL SELECT m.id FROM unnest($4::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT l.media_id AS id FROM lyrics l JOIN media x ON x.id=l.media_id WHERE l.poet_id=e.i AND x.status='published' AND ($6::text='' OR x.kind=$6::text) ORDER BY l.media_id DESC LIMIT 20) m
 UNION ALL SELECT m.id FROM unnest($5::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT mc.media_id AS id FROM media_categories mc JOIN media x ON x.id=mc.media_id WHERE mc.category_id=e.i AND x.status='published' AND ($6::text='' OR x.kind=$6::text) ORDER BY mc.media_id DESC LIMIT 20) m
 UNION ALL (SELECT id FROM media WHERE status='published' AND published_at > now() - interval '30 days' AND ($6::text='' OR kind=$6::text) ORDER BY views DESC LIMIT 60)
) c
WHERE NOT EXISTS (SELECT 1 FROM media_feedback x WHERE x.user_id=$1 AND x.media_id=c.id)
  AND NOT EXISTS (SELECT 1 FROM favorites x WHERE x.user_id=$1 AND x.media_id=c.id)
  AND NOT EXISTS (SELECT 1 FROM history x WHERE x.user_id=$1 AND x.media_id=c.id AND x.played_at > now() - interval '14 days')`,
		u, arts, hays, poets, cats, kind)
	if err != nil {
		return recPack{}, err
	}
	ids := []int64{}
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	if len(ids) == 0 {
		return recPack{Personalized: personalized, Items: []recItem{}}, nil
	}
	cr, err := a.DB.Query(ctx, `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,''),COALESCE(m.duration_sec,0),m.views,
COALESCE(a.name,''),COALESCE(a.slug,''),COALESCE(m.artist_id,0),COALESCE(m.hayat_id,0),COALESCE(l.poet_id,0),
COALESCE((SELECT array_agg(category_id) FROM media_categories WHERE media_id=m.id),'{}'::bigint[]),
(EXTRACT(EPOCH FROM now()-COALESCE(m.published_at,m.created_at))/86400.0)::float8
FROM media m LEFT JOIN artists a ON a.id=m.artist_id LEFT JOIN lyrics l ON l.media_id=m.id WHERE m.id = ANY($1)`, ids)
	if err != nil {
		return recPack{}, err
	}
	seen := map[int64]bool{}
	cands := []*recCand{}
	for cr.Next() {
		c := &recCand{}
		if cr.Scan(&c.ID, &c.Slug, &c.Title, &c.Kind, &c.CoverURL, &c.DurationS, &c.Views, &c.Artist, &c.ArtistSlug, &c.ArtistID, &c.HayatID, &c.PoetID, &c.Cats, &c.Age) != nil || seen[c.ID] {
			continue
		}
		seen[c.ID] = true
		scoreCand(c, aff, u, salt)
		cands = append(cands, c)
	}
	cr.Close()
	sort.Slice(cands, func(i, j int) bool { return cands[i].Score > cands[j].Score })
	if len(cands) > 400 {
		cands = cands[:400]
	}
	picked := pickDiverse(cands, recPoolSize)
	names := a.recNames(ctx, picked)
	items := make([]recItem, 0, len(picked))
	for _, c := range picked {
		c.Reason = recReason(c, names, followed)
		items = append(items, c.recItem)
	}
	return recPack{Personalized: personalized, Items: items}, nil
}

func (a *App) recNames(ctx context.Context, picked []*recCand) map[string]string {
	hs, ps, cs := []int64{}, []int64{}, []int64{}
	for _, c := range picked {
		if len(c.best) < 3 {
			continue
		}
		id, _ := strconv.ParseInt(c.best[2:], 10, 64)
		switch c.best[0] {
		case 'h':
			hs = append(hs, id)
		case 'p':
			ps = append(ps, id)
		case 'c':
			cs = append(cs, id)
		}
	}
	out := map[string]string{}
	rows, err := a.DB.Query(ctx, `SELECT 'h', id, name FROM hayats WHERE id = ANY($1)
UNION ALL SELECT 'p', id, name FROM poets WHERE id = ANY($2)
UNION ALL SELECT 'c', id, name FROM categories WHERE id = ANY($3)`, hs, ps, cs)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var t, n string
		var id int64
		if rows.Scan(&t, &id, &n) == nil {
			out[affKey(t, id)] = n
		}
	}
	return out
}

func recReason(c *recCand, names map[string]string, followed map[string]bool) string {
	if c.best == "" {
		return "پرطرفدار این روزها"
	}
	switch c.best[0] {
	case 'a':
		if followed[c.best] {
			return "از مداح دنبال‌شده: " + c.Artist
		}
		return "چون آثار " + c.Artist + " را دوست دارید"
	case 'h':
		if n := names[c.best]; n != "" {
			return "از هیئت موردعلاقه: " + n
		}
	case 'p':
		if n := names[c.best]; n != "" {
			return "شعری از " + n + " که دوست دارید"
		}
	case 'c':
		if n := names[c.best]; n != "" {
			return "هم‌موضوع با آثار موردعلاقه شما: " + n
		}
	}
	return "مشابه آثار موردعلاقه شما"
}

// recVer نسخه پیشنهادهای کاربر؛ هر بسته کش‌شده با نسخه‌ای که هنگام شروع ساختش خوانده برچسب می‌خورد
// و فقط تا وقتی نسخه عوض نشده معتبر است (ساخت‌های در حال اجرا هنگام تغییر تنظیمات، کش کهنه نمی‌سازند).
func (a *App) recVer(ctx context.Context, u int64) int64 {
	v, _ := a.RDB.Get(ctx, fmt.Sprintf("rec:ver:%d", u)).Int64()
	return v
}

// recSoftVer نسخه «نرم»: تغییرهای معمولی (دنبال کردن، علاقه‌مندی، لایک) فقط فهرست‌هایی را که از صفحه اول شروع می‌شوند تازه می‌کنند؛
// صفحه‌های بعدیِ یک پیمایش در حال انجام روی همان بسته می‌مانند تا ردیف‌ها جابه‌جا نشوند. تغییرهای حساس (کلید یادگیری، «دوست ندارم»،
// پاک کردن سابقه) از recDropCache می‌آیند و همه چیز را فوری بی‌اعتبار می‌کنند.
func (a *App) recSoftVer(ctx context.Context, u int64) int64 {
	v, _ := a.RDB.Get(ctx, fmt.Sprintf("rec:sver:%d", u)).Int64()
	return v
}

func (a *App) recSoftDrop(ctx context.Context, u int64) {
	vk := fmt.Sprintf("rec:sver:%d", u)
	a.RDB.Incr(ctx, vk)
	a.RDB.Expire(ctx, vk, 30*24*time.Hour)
}

// recValid بسته کش‌شده معتبر است اگر نسخه سخت برابر باشد و (برای درخواست صفحه اول) نسخه نرم هم برابر باشد.
func recValid(packV, packS, ver, sver int64, paging bool) bool {
	return packV == ver && (paging || packS == sver)
}

func (a *App) recDropCache(ctx context.Context, u int64) {
	vk := fmt.Sprintf("rec:ver:%d", u)
	a.RDB.Incr(ctx, vk)
	a.RDB.Expire(ctx, vk, 30*24*time.Hour) // بسیار بیشتر از عمر کش (۱۰ دقیقه)
	a.RDB.Del(ctx, fmt.Sprintf("rec:%d:", u), fmt.Sprintf("rec:%d:audio", u), fmt.Sprintf("rec:%d:video", u), fmt.Sprintf("rec:reels:%d", u))
}

// Recommendations GET /api/recommendations?kind=audio|video&offset=0&limit=24[&refresh=1]
func (a *App) Recommendations(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := optUID(r)
	kind := r.URL.Query().Get("kind")
	if kind != "audio" && kind != "video" {
		kind = ""
	}
	off, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	lim, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if lim <= 0 || lim > 48 {
		lim = 24
	}
	if off < 0 {
		off = 0
	}
	key := fmt.Sprintf("rec:%d:%s", u, kind)
	saltKey := fmt.Sprintf("rec:salt:%d", u)
	if r.URL.Query().Get("refresh") == "1" && u > 0 && a.rateLimit(ctx, fmt.Sprintf("recr:%d", u), 6, time.Minute) {
		a.RDB.Del(ctx, key)
		if n, err := a.RDB.Incr(ctx, saltKey).Result(); err == nil && n == 1 {
			a.RDB.Expire(ctx, saltKey, 24*time.Hour)
		}
	}
	ver, sver := a.recVer(ctx, u), a.recSoftVer(ctx, u)
	var pack recPack
	hit := false
	if s, err := a.RDB.Get(ctx, key).Result(); err == nil && json.Unmarshal([]byte(s), &pack) == nil && recValid(pack.V, pack.S, ver, sver, off > 0) {
		hit = true
	}
	if !hit {
		salt, _ := a.RDB.Get(ctx, saltKey).Int64()
		p, err := a.buildRecs(ctx, u, kind, salt)
		if err != nil {
			httpErr(w, 500, "پیشنهادها در دسترس نیستند")
			return
		}
		pack = p
		pack.V, pack.S = ver, sver // نسخه‌هایی که پیش از شروع ساخت خوانده شد
		if b, err := json.Marshal(pack); err == nil {
			a.RDB.Set(ctx, key, b, 10*time.Minute)
		}
	}
	total := len(pack.Items)
	end := off + lim
	if off > total {
		off = total
	}
	if end > total {
		end = total
	}
	var next any
	if end < total {
		next = end
	}
	if u > 0 {
		w.Header().Set("Cache-Control", "private, no-store")
	}
	writeJSON(w, 200, map[string]any{"personalized": pack.Personalized, "items": pack.Items[off:end], "total": total, "next_offset": next})
}
