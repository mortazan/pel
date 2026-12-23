package app

import (
	"context"
	"log"
	"time"
)

// ایندکس‌های مخصوص حجم بالا (حدود یک میلیون اثر). با CONCURRENTLY و در پس‌زمینه ساخته می‌شوند
// تا هنگام ساخت، سایت روی دیتابیس موجود قفل نشود. اگر ساخت نیمه‌کاره بماند، ایندکس INVALID
// می‌شود؛ در scripts/SCALING.md روش پاک‌کردنش آمده است.
var indexes17 = []string{
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_media_pop ON media (status, views DESC, id DESC)`,
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_media_kind_pop ON media (status, kind, views DESC)`,
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_media_pubdate ON media (status, published_at DESC NULLS LAST, id DESC)`,
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_media_artist_pop ON media (artist_id, views DESC) WHERE status = 'published'`,
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_media_hayat_pop ON media (hayat_id, views DESC) WHERE status = 'published'`,
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_media_tags_rev ON media_tags (tag_id, media_id DESC)`,
	`CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_lyrics_poet_media ON lyrics (poet_id, media_id DESC)`,
}

func (a *App) buildIndexes() {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	defer cancel()
	c, err := a.DB.Acquire(ctx)
	if err != nil {
		return
	}
	defer c.Release()
	var got bool
	if c.QueryRow(ctx, `SELECT pg_try_advisory_lock(727002)`).Scan(&got) != nil || !got {
		return // سرویس دیگری در حال ساخت است
	}
	defer c.Exec(context.Background(), `SELECT pg_advisory_unlock(727002)`)
	for _, q := range indexes17 {
		if _, err := c.Exec(ctx, q); err != nil {
			log.Println("index:", err)
		}
	}
}
