package app

import (
	"fmt"
	"math/rand"
	"net/http"
	"time"
)

// ReelView شمارنده بازدید عمومی ریلز (برای محبوب‌ترین‌ها). هر کلاینت در هر ۳۰ دقیقه برای هر ریلز یک بار شمرده می‌شود؛
// کارگر هر ۴۵ ثانیه شمارنده‌های Redis را در جدول می‌ریزد.
func (a *App) ReelView(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	if id <= 0 {
		httpErr(w, 400, "شناسه نامعتبر")
		return
	}
	ctx := r.Context()
	if ok, _ := a.RDB.SetNX(ctx, fmt.Sprintf("rview:%s:%d", clientIP(r), id), 1, 30*time.Minute).Result(); ok {
		a.RDB.Incr(ctx, fmt.Sprintf("rviews:%d", id))
	}
	w.WriteHeader(http.StatusNoContent)
}

// ReelWatch مدت تماشای واقعی یک ریلز را برای یادگیری پیشنهادها ثبت می‌کند (فقط کاربر واردشده).
// تماشای کامل (۸۰٪ مدت یا یک دور تکرار) نشانه مثبت، تماشای ≥۳ ثانیه نشانه ملایم و رد شدن در کمتر از ۱٫۵ ثانیه نشانه منفی ملایم است.
func (a *App) ReelWatch(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Watched  float64 `json:"watched"`
		Duration float64 `json:"duration"`
		Loops    int     `json:"loops"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	id, u := pid(r, "id"), uid(r)
	if id <= 0 || in.Watched < 0.3 {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if !a.learnOn(r.Context(), u) { // یادگیری خاموش است: چیزی ثبت نمی‌شود
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if !a.rateLimit(r.Context(), fmt.Sprintf("rw:%d", u), 240, time.Minute) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	watched := in.Watched
	if watched > 3600 {
		watched = 3600
	}
	loops := in.Loops
	if loops < 0 {
		loops = 0
	}
	if loops > 20 {
		loops = 20
	}
	completed := loops >= 1 || (in.Duration >= 1 && watched >= 0.8*in.Duration)
	a.DB.Exec(r.Context(), `INSERT INTO reel_views(user_id,reel_id,watched_sec,loops,completed)
SELECT $1::bigint,id,$3::real,$4::int,$5::boolean FROM reels WHERE id=$2 AND status='published'
 AND COALESCE((SELECT learn_activity FROM privacy_prefs WHERE user_id=$1), true)
ON CONFLICT (user_id,reel_id) DO UPDATE SET watched_sec=GREATEST(reel_views.watched_sec,EXCLUDED.watched_sec),
 loops=GREATEST(reel_views.loops,EXCLUDED.loops), completed=reel_views.completed OR EXCLUDED.completed, updated_at=now()`,
		u, id, float32(watched), loops, completed)
	// پاک‌سازی تدریجی ردیف‌های قدیمی (حدود یک بار در هر ۲۰۰ درخواست)
	if rand.Intn(200) == 0 {
		a.DB.Exec(r.Context(), `DELETE FROM reel_views WHERE ctid IN (SELECT ctid FROM reel_views WHERE updated_at < now() - interval '120 days' LIMIT 1000)`)
	}
	w.WriteHeader(http.StatusNoContent)
}
