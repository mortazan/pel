package app

import (
	"context"
	"net/http"
	"strconv"
)

func feedSeenKey(uid int64) string { return "feed:seen:" + strconv.FormatInt(uid, 10) }

// feedIDs شناسه آثار تازه از مداحان، شاعران، هیئت‌ها و موضوع‌های دنبال‌شده را برمی‌گرداند (جدیدترین اول).
// هر شاخه از ایندکس خودش استفاده می‌کند تا با میلیون‌ها اثر هم سریع بماند.
func (a *App) feedIDs(ctx context.Context, uid, before, after int64, limit int) ([]int64, error) {
	rows, err := a.DB.Query(ctx, `WITH f AS (SELECT target_type AS t, target_id AS i FROM follows WHERE user_id=$1)
(SELECT m.id FROM media m WHERE m.status='published' AND NOT EXISTS (SELECT 1 FROM media_feedback x WHERE x.user_id=$1 AND x.media_id=m.id AND x.value=-1) AND EXISTS (SELECT 1 FROM media_artists z WHERE z.media_id=m.id AND z.artist_id IN (SELECT i FROM f WHERE t='artist'))
   AND ($2::bigint=0 OR m.id<$2) AND m.id>$3 ORDER BY m.id DESC LIMIT $4)
UNION
(SELECT m.id FROM media m WHERE m.status='published' AND NOT EXISTS (SELECT 1 FROM media_feedback x WHERE x.user_id=$1 AND x.media_id=m.id AND x.value=-1) AND EXISTS (SELECT 1 FROM media_hayats z WHERE z.media_id=m.id AND z.hayat_id IN (SELECT i FROM f WHERE t='hayat'))
   AND ($2::bigint=0 OR m.id<$2) AND m.id>$3 ORDER BY m.id DESC LIMIT $4)
UNION
(SELECT m.id FROM media m WHERE m.status='published' AND NOT EXISTS (SELECT 1 FROM media_feedback x WHERE x.user_id=$1 AND x.media_id=m.id AND x.value=-1) AND EXISTS (SELECT 1 FROM media_poets z WHERE z.media_id=m.id AND z.poet_id IN (SELECT i FROM f WHERE t='poet'))
   AND ($2::bigint=0 OR m.id<$2) AND m.id>$3 ORDER BY m.id DESC LIMIT $4)
UNION
(SELECT mc.media_id FROM media_categories mc JOIN media m ON m.id=mc.media_id WHERE m.status='published' AND NOT EXISTS (SELECT 1 FROM media_feedback x WHERE x.user_id=$1 AND x.media_id=m.id AND x.value=-1)
   AND mc.category_id IN (SELECT i FROM f WHERE t IN ('topic','style','occasion','speech_topic'))
   AND ($2::bigint=0 OR mc.media_id<$2) AND mc.media_id>$3 ORDER BY mc.media_id DESC LIMIT $4)
ORDER BY 1 DESC LIMIT $4`, uid, before, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (a *App) feedSeen(ctx context.Context, uid int64) (int64, bool) {
	v, err := a.RDB.Get(ctx, feedSeenKey(uid)).Int64()
	return v, err == nil
}

// MyFeed خوراک شخصی: تازه‌ترین آثار دنبال‌شده‌ها، همراه با دلیل نمایش هر اثر.
func (a *App) MyFeed(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	ctx, u := r.Context(), uid(r)
	limit := intParam(r.URL.Query().Get("limit"), 24, 1, 48)
	cursor := cursorParam(r)
	ids, err := a.feedIDs(ctx, u, cursor, 0, limit+1)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var next *int64
	if len(ids) > limit {
		ids = ids[:limit]
		n := ids[limit-1]
		next = &n
	}
	items := []map[string]any{}
	if len(ids) > 0 {
		items, err = a.rowsJSON(ctx, `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug,
(m.artist_id IN (SELECT target_id FROM follows WHERE user_id=$2 AND target_type='artist')) AS r_artist,
(m.hayat_id IN (SELECT target_id FROM follows WHERE user_id=$2 AND target_type='hayat')) AS r_hayat,
COALESCE(hy.name,'') AS hayat,
(l.poet_id IN (SELECT target_id FROM follows WHERE user_id=$2 AND target_type='poet')) AS r_poet,
COALESCE(po.name,'') AS poet,
COALESCE((SELECT c.name FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id
  AND mc.category_id IN (SELECT target_id FROM follows WHERE user_id=$2 AND target_type IN ('topic','style','occasion','speech_topic')) LIMIT 1),'') AS r_cat
FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id LEFT JOIN hayats hy ON hy.id=m.hayat_id
LEFT JOIN lyrics l ON l.media_id=m.id LEFT JOIN poets po ON po.id=l.poet_id
WHERE m.id = ANY($1) ORDER BY m.id DESC`, ids, u)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
	}
	out := map[string]any{"items": items, "next_cursor": next}
	if cursor == 0 {
		seen, _ := a.feedSeen(ctx, u)
		out["seen"] = seen
		if len(ids) > 0 {
			out["latest"] = ids[0]
		}
	}
	writeJSON(w, 200, out)
}

// FeedUnread تعداد آثار تازه‌تر از آخرین بازدید خوراک (حداکثر ۹۹+).
func (a *App) FeedUnread(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	ctx, u := r.Context(), uid(r)
	seen, ok := a.feedSeen(ctx, u)
	if !ok {
		// اولین بار: از همین لحظه به بعد را «تازه» حساب کن
		var maxID int64
		a.DB.QueryRow(ctx, `SELECT COALESCE(max(id),0) FROM media WHERE status='published'`).Scan(&maxID)
		a.RDB.Set(ctx, feedSeenKey(u), maxID, 0)
		writeJSON(w, 200, map[string]int{"count": 0})
		return
	}
	ids, err := a.feedIDs(ctx, u, 0, seen, 100)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, map[string]int{"count": len(ids)})
}

func (a *App) FeedSeen(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID int64 `json:"id"`
	}
	if !decode(r, &in) || in.ID < 0 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	if cur, ok := a.feedSeen(r.Context(), uid(r)); !ok || in.ID > cur {
		a.RDB.Set(r.Context(), feedSeenKey(uid(r)), in.ID, 0)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// MyFollowsDetail دنبال‌شده‌ها با نام و نشانی، برای صفحه کتابخانه.
func (a *App) MyFollowsDetail(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	a.respondRows(w, r, `SELECT * FROM (
SELECT f.target_type AS type,x.id,x.slug,x.name,COALESCE(x.avatar_url,'') AS avatar_url FROM follows f JOIN artists x ON x.id=f.target_id WHERE f.user_id=$1 AND f.target_type='artist'
UNION ALL
SELECT f.target_type,x.id,x.slug,x.name,COALESCE(x.avatar_url,'') FROM follows f JOIN poets x ON x.id=f.target_id WHERE f.user_id=$1 AND f.target_type='poet'
UNION ALL
SELECT f.target_type,x.id,x.slug,x.name,COALESCE(x.avatar_url,'') FROM follows f JOIN hayats x ON x.id=f.target_id WHERE f.user_id=$1 AND f.target_type='hayat'
UNION ALL
SELECT f.target_type,x.id,x.slug,x.name,'' FROM follows f JOIN categories x ON x.id=f.target_id WHERE f.user_id=$1 AND f.target_type IN ('topic','style','occasion','speech_topic')
UNION ALL
SELECT f.target_type,x.id,x.slug,x.name,'' FROM follows f JOIN channels x ON x.id=f.target_id WHERE f.user_id=$1 AND f.target_type='channel'
) t ORDER BY name`, uid(r))
}
