package app

import (
	"context"
	"fmt"
	"net/http"
	"time"
)

// learnOn آیا یادگیری پیشنهادها از رفتار کاربر (تماشای ریلز، تاریخچه پخش) روشن است؟ پیش‌فرض روشن.
// نتیجه کوتاه‌مدت در Redis نگه داشته می‌شود تا هر درخواست تماشا یک پرس‌وجوی اضافه نزند.
func (a *App) learnOn(ctx context.Context, u int64) bool {
	if u == 0 {
		return false
	}
	key := fmt.Sprintf("learn:%d", u)
	if v, err := a.RDB.Get(ctx, key).Result(); err == nil {
		return v != "0"
	}
	on := true
	var db bool
	if a.DB.QueryRow(ctx, `SELECT learn_activity FROM privacy_prefs WHERE user_id=$1`, u).Scan(&db) == nil {
		on = db
	}
	val := "1"
	if !on {
		val = "0"
	}
	// SetNX: اگر در فاصله خواندن پایگاه‌داده، کاربر کلید را عوض کرده و مقدار تازه را نوشته باشد، مقدار کهنه رویش نمی‌نشیند
	a.RDB.SetNX(ctx, key, val, 10*time.Minute)
	return on
}

func (a *App) GetPrivacy(w http.ResponseWriter, r *http.Request) {
	u := uid(r)
	var n int64
	a.DB.QueryRow(r.Context(), `SELECT count(*) FROM reel_views WHERE user_id=$1`, u).Scan(&n)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]any{"learn_activity": a.learnOn(r.Context(), u), "reel_views": n})
}

// PutPrivacy خاموش یا روشن کردن یادگیری؛ با خاموش شدن، ثبت تماشای ریلز متوقف و تاریخچه و تماشا از پیشنهادها کنار گذاشته می‌شود.
func (a *App) PutPrivacy(w http.ResponseWriter, r *http.Request) {
	var in struct {
		LearnActivity *bool `json:"learn_activity"`
	}
	if !decode(r, &in) || in.LearnActivity == nil {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	u := uid(r)
	if _, err := a.DB.Exec(r.Context(), `INSERT INTO privacy_prefs(user_id,learn_activity) VALUES($1,$2)
ON CONFLICT (user_id) DO UPDATE SET learn_activity=EXCLUDED.learn_activity, updated_at=now()`, u, *in.LearnActivity); err != nil {
		httpErr(w, 500, "ذخیره ممکن نشد")
		return
	}
	val := "1"
	if !*in.LearnActivity {
		val = "0"
	}
	// ترتیب مهم است: پایگاه‌داده ← مقدار کلید در Redis ← افزایش نسخه پیشنهادها.
	// هر ساخت پیشنهادی که بعد از افزایش نسخه شروع شود، مقدار تازه را می‌بیند؛ ساخت‌های قبلی با نسخه کهنه بی‌اعتبار می‌شوند.
	if err := a.RDB.Set(r.Context(), fmt.Sprintf("learn:%d", u), val, 24*time.Hour).Err(); err != nil {
		a.RDB.Del(r.Context(), fmt.Sprintf("learn:%d", u))
	}
	a.recDropCache(r.Context(), u)
	writeJSON(w, 200, map[string]bool{"learn_activity": *in.LearnActivity})
}

// ClearReelHistory فقط سابقه تماشای ریلز را پاک می‌کند (تاریخچه پخش آثار جداست).
func (a *App) ClearReelHistory(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM reel_views WHERE user_id=$1`, uid(r))
	a.recDropCache(r.Context(), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}
