package main

import (
	"context"
	"log"
	"time"

	"plan3/internal/app"
)

// downloadLoop صف ساخت فایل‌های دانلودی را جدا از تبدیل ویدئو اجرا می‌کند تا پشت آن معطل نماند.
func downloadLoop(ctx context.Context, a *app.App) {
	for {
		res, err := a.RDB.BRPop(ctx, 0, "queue:download").Result()
		if err != nil {
			time.Sleep(time.Second)
			continue
		}
		slug := res[1]
		if err := a.BuildTagged(ctx, slug); err != nil {
			log.Println("download build failed:", slug, err)
			a.RDB.Set(ctx, "dl:fail:"+slug, 1, 5*time.Minute)
		}
		a.RDB.Del(ctx, "dl:pending:"+slug)
	}
}
