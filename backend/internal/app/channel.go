package app

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

// ArtistGet اطلاعات «کانال» یک مداح: مشخصات، تعداد دنبال‌کننده، تعداد آثار و مجموع بازدید.
// به‌جای خواندن فهرست همه مداحان، فقط همین یک ردیف را می‌خواند (برای حجم بالا مناسب است).
func (a *App) ArtistGet(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	a.cached(w, r, 120*time.Second, func() (any, int) {
		rows, err := a.rowsJSON(r.Context(), `SELECT ar.id,ar.slug,ar.name,ar.role,COALESCE(ar.bio,'') AS bio,COALESCE(ar.avatar_url,'') AS avatar_url,
(SELECT count(*) FROM follows f WHERE f.target_type='artist' AND f.target_id=ar.id) AS followers,
(SELECT count(*) FROM media m JOIN media_artists ma ON ma.media_id=m.id WHERE ma.artist_id=ar.id AND m.status='published') AS media_count,
(SELECT COALESCE(sum(m.views),0) FROM media m JOIN media_artists ma ON ma.media_id=m.id WHERE ma.artist_id=ar.id AND m.status='published') AS total_views
FROM artists ar WHERE ar.slug=$1`, slug)
		if err != nil || len(rows) == 0 {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		return rows[0], 200
	})
}
