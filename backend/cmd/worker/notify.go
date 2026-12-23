package main

import (
	"context"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"

	"plan3/internal/app"
)

// notifyLoop شناسه آثار تازه‌منتشرشده را ۹۰ ثانیه جمع می‌کند و یک‌جا برای دنبال‌کنندگان اعلان می‌فرستد.
func notifyLoop(ctx context.Context, a *app.App) {
	var batch []int64
	var first, lastFlush, lastPurge time.Time
	for {
		res, err := a.RDB.BRPop(ctx, 5*time.Second, "queue:notify", "queue:notify:live", "queue:notify:reply", "queue:notify:reel").Result()
		if err == nil && len(res) == 2 {
			if id, perr := strconv.ParseInt(res[1], 10, 64); perr == nil {
				if res[0] == "queue:notify:live" {
					go a.NotifyLive(ctx, id) // شروع پخش زنده فوری است و منتظر تجمیع نمی‌ماند
				} else if res[0] == "queue:notify:reply" {
					go a.NotifyReply(ctx, id)
				} else if res[0] == "queue:notify:reel" {
					go a.NotifyReel(ctx, id)
				} else {
					if len(batch) == 0 {
						first = time.Now()
					}
					batch = append(batch, id)
				}
			}
		} else if err != nil && err != redis.Nil {
			time.Sleep(time.Second)
		}
		if len(batch) > 0 && (time.Since(first) > 90*time.Second || len(batch) >= 50) {
			a.NotifyBatch(ctx, batch)
			batch = nil
		}
		if time.Since(lastFlush) > time.Minute {
			a.FlushPending(ctx)
			a.CheckEventReminders(ctx)
			lastFlush = time.Now()
		}
		if time.Since(lastPurge) > time.Hour {
			a.PurgeNotifications(ctx)
			lastPurge = time.Now()
		}
	}
}
