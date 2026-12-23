package app

import (
	"fmt"
	"net/http"
	"time"
)

// MediaState وضعیت اثر برای کاربر (منوی ⋯): علاقه‌مندی، لایک، بازخورد (دوست دارم/ندارم) و «بعداً»
func (a *App) MediaState(w http.ResponseWriter, r *http.Request) {
	var fav, liked, later bool
	var fb int
	a.DB.QueryRow(r.Context(), `SELECT
EXISTS(SELECT 1 FROM favorites WHERE user_id=$1 AND media_id=$2),
EXISTS(SELECT 1 FROM likes WHERE user_id=$1 AND target_type='media' AND target_id=$2),
EXISTS(SELECT 1 FROM watch_later WHERE user_id=$1 AND media_id=$2),
COALESCE((SELECT value FROM media_feedback WHERE user_id=$1 AND media_id=$2),0)`, uid(r), pid(r, "id")).Scan(&fav, &liked, &later, &fb)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]any{"favorite": fav, "liked": liked, "later": later, "feedback": fb})
}

// SetFeedback «این محتوا را دوست دارم / ندارم»؛ value=0 بازخورد را برمی‌دارد. اثرهای «دوست ندارم» از خوراک و ریلز کاربر حذف می‌شوند.
func (a *App) SetFeedback(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Value int `json:"value"`
	}
	if !decode(r, &in) || in.Value < -1 || in.Value > 1 {
		httpErr(w, 400, "value باید ۱-، ۰ یا ۱ باشد")
		return
	}
	if in.Value == 0 {
		a.DB.Exec(r.Context(), `DELETE FROM media_feedback WHERE user_id=$1 AND media_id=$2`, uid(r), pid(r, "id"))
	} else if !a.rateLimit(r.Context(), fmt.Sprintf("fb:%d", uid(r)), 200, time.Hour) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	} else if tag, _ := a.DB.Exec(r.Context(), `INSERT INTO media_feedback(user_id,media_id,value) SELECT $1::bigint,id,$3::smallint FROM media WHERE id=$2 AND status='published'
ON CONFLICT (user_id,media_id) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, uid(r), pid(r, "id"), in.Value); tag.RowsAffected() == 0 {
		httpErr(w, 404, "اثر یافت نشد")
		return
	}
	a.recDropCache(r.Context(), uid(r))
	writeJSON(w, 200, map[string]int{"feedback": in.Value})
}

func (a *App) AddLater(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `INSERT INTO watch_later(user_id,media_id) SELECT $1::bigint,id FROM media WHERE id=$2 AND status='published' ON CONFLICT DO NOTHING`, uid(r), pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"later": true})
}

func (a *App) DelLater(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM watch_later WHERE user_id=$1 AND media_id=$2`, uid(r), pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"later": false})
}

func (a *App) MyLater(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	a.respondRows(w, r, `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug
FROM watch_later w JOIN media m ON m.id=w.media_id LEFT JOIN artists ar ON ar.id=m.artist_id
WHERE w.user_id=$1 AND m.status='published' ORDER BY w.created_at DESC LIMIT 100`, uid(r))
}
