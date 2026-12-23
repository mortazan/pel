package app

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

var (
	vapidMu            sync.Mutex
	vapidPub, vapidPri string
	// بدون پیگیری ریدایرکت: نشانی اشتراک را کاربر می‌دهد و نباید به سرویس داخلی هدایت شود
	pushHTTP = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	irst     = time.FixedZone("IRST", 3*3600+1800)
)

// vapid کلیدهای VAPID را برمی‌گرداند: از محیط، وگرنه از دیتابیس، وگرنه یک‌بار می‌سازد و در دیتابیس نگه می‌دارد
// (تغییر کلید، همه اشتراک‌ها را باطل می‌کند، پس باید ماندگار باشد).
func (a *App) vapid(ctx context.Context) (string, string, error) {
	vapidMu.Lock()
	defer vapidMu.Unlock()
	if vapidPub != "" {
		return vapidPub, vapidPri, nil
	}
	if pub, pri := os.Getenv("VAPID_PUBLIC_KEY"), os.Getenv("VAPID_PRIVATE_KEY"); pub != "" && pri != "" {
		vapidPub, vapidPri = pub, pri
		return pub, pri, nil
	}
	read := func() (string, string) {
		var pub, pri string
		a.DB.QueryRow(ctx, `SELECT value FROM app_kv WHERE key='vapid_pub'`).Scan(&pub)
		a.DB.QueryRow(ctx, `SELECT value FROM app_kv WHERE key='vapid_priv'`).Scan(&pri)
		return pub, pri
	}
	if pub, pri := read(); pub != "" && pri != "" {
		vapidPub, vapidPri = pub, pri
		return pub, pri, nil
	}
	pri, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return "", "", err
	}
	a.DB.Exec(ctx, `INSERT INTO app_kv(key,value) VALUES('vapid_pub',$1),('vapid_priv',$2) ON CONFLICT (key) DO NOTHING`, pub, pri)
	// اگر هم‌زمان نمونه دیگری ساخته باشد، همان را بخوان
	pub, pri = read()
	if pub == "" || pri == "" {
		return "", "", fmt.Errorf("کلید VAPID ذخیره نشد")
	}
	vapidPub, vapidPri = pub, pri
	return pub, pri, nil
}

func (a *App) pushSubject() string {
	if strings.HasPrefix(a.Cfg.SiteURL, "https://") {
		return a.Cfg.SiteURL
	}
	if a.Cfg.AdminEmail != "" {
		return "mailto:" + a.Cfg.AdminEmail
	}
	return "mailto:admin@example.com"
}

// فقط سرویس‌های Push شناخته‌شده پذیرفته می‌شوند (جلوگیری از SSRF).
var pushHosts = []string{"fcm.googleapis.com", "push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"}

func allowedEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || len(raw) > 1500 || (u.Port() != "" && u.Port() != "443") {
		return false
	}
	host := strings.ToLower(u.Hostname())
	hosts := pushHosts
	if extra := env("PUSH_ALLOWED_HOSTS", ""); extra != "" {
		hosts = append(append([]string{}, pushHosts...), strings.Split(extra, ",")...)
	}
	for _, h := range hosts {
		h = strings.ToLower(strings.TrimSpace(h))
		if h != "" && (host == h || strings.HasSuffix(host, "."+h)) {
			return true
		}
	}
	return false
}

// ---------- API ----------

func (a *App) PushKey(w http.ResponseWriter, r *http.Request) {
	pub, _, err := a.vapid(r.Context())
	if err != nil {
		httpErr(w, 503, "اعلان وب در دسترس نیست")
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	writeJSON(w, 200, map[string]string{"public_key": pub})
}

type subIn struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

func (a *App) PushSubscribe(w http.ResponseWriter, r *http.Request) {
	if !a.rateLimit(r.Context(), fmt.Sprintf("pushsub:%d", uid(r)), 30, time.Hour) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	var in subIn
	if !decode(r, &in) || !allowedEndpoint(in.Endpoint) || len(in.Keys.P256dh) < 20 || len(in.Keys.P256dh) > 200 || len(in.Keys.Auth) < 8 || len(in.Keys.Auth) > 100 {
		httpErr(w, 400, "اشتراک نامعتبر است")
		return
	}
	u := uid(r)
	ua := r.UserAgent()
	if len(ua) > 200 {
		ua = ua[:200]
	}
	if _, err := a.DB.Exec(r.Context(), `INSERT INTO push_subs(user_id,endpoint,p256dh,auth,ua) VALUES($1,$2,$3,$4,$5)
ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,ua=EXCLUDED.ua,fails=0`,
		u, in.Endpoint, in.Keys.P256dh, in.Keys.Auth, ua); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.DB.Exec(r.Context(), `INSERT INTO push_prefs(user_id) VALUES($1) ON CONFLICT DO NOTHING`, u)
	a.DB.Exec(r.Context(), `DELETE FROM push_subs WHERE id IN (SELECT id FROM push_subs WHERE user_id=$1 ORDER BY id DESC OFFSET 10)`, u)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) PushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var in subIn
	if !decode(r, &in) || in.Endpoint == "" {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `DELETE FROM push_subs WHERE endpoint=$1 AND user_id=$2`, in.Endpoint, uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type pushPrefs struct {
	Enabled     bool `json:"enabled"`
	Quiet       bool `json:"quiet"`
	QuietStart  int  `json:"quiet_start"`
	QuietEnd    int  `json:"quiet_end"`
	MaxPerDay   int  `json:"max_per_day"`
	Feed        bool   `json:"feed"`
	Live        bool   `json:"live"`
	Replies     bool   `json:"replies"`
	Reels       bool   `json:"reels"`
	Events      string `json:"events"`
	Devices     int  `json:"devices"`
	Registered  bool `json:"registered,omitempty"`
}

func (a *App) loadPrefs(ctx context.Context, u int64) pushPrefs {
	p := pushPrefs{Enabled: true, Quiet: true, QuietStart: 23, QuietEnd: 7, MaxPerDay: 5, Feed: true, Live: true, Replies: true, Reels: true, Events: "all"}
	a.DB.QueryRow(ctx, `SELECT enabled,quiet,quiet_start,quiet_end,max_per_day,feed,live,events,replies,reels FROM push_prefs WHERE user_id=$1`, u).
		Scan(&p.Enabled, &p.Quiet, &p.QuietStart, &p.QuietEnd, &p.MaxPerDay, &p.Feed, &p.Live, &p.Events, &p.Replies, &p.Reels)
	a.DB.QueryRow(ctx, `SELECT count(*) FROM push_subs WHERE user_id=$1`, u).Scan(&p.Devices)
	return p
}

func (a *App) PushPrefsGet(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, a.loadPrefs(r.Context(), uid(r)))
}

func (a *App) PushPrefsPut(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Enabled   bool   `json:"enabled"`
		Quiet     bool   `json:"quiet"`
		MaxPerDay int    `json:"max_per_day"`
		Feed      bool   `json:"feed"`
		Live      bool   `json:"live"`
		Replies   bool   `json:"replies"`
		Reels     bool   `json:"reels"`
		Events    string `json:"events"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	switch in.MaxPerDay {
	case 1, 3, 5, 10, 20:
	default:
		httpErr(w, 400, "حداکثر روزانه باید ۱، ۳، ۵، ۱۰ یا ۲۰ باشد")
		return
	}
	if in.Events != "all" && in.Events != "followed" && in.Events != "off" {
		httpErr(w, 400, "events باید all، followed یا off باشد")
		return
	}
	if _, err := a.DB.Exec(r.Context(), `INSERT INTO push_prefs(user_id,enabled,quiet,max_per_day,feed,live,events,replies,reels) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
ON CONFLICT (user_id) DO UPDATE SET enabled=EXCLUDED.enabled,quiet=EXCLUDED.quiet,max_per_day=EXCLUDED.max_per_day,feed=EXCLUDED.feed,live=EXCLUDED.live,events=EXCLUDED.events,replies=EXCLUDED.replies,reels=EXCLUDED.reels`,
		uid(r), in.Enabled, in.Quiet, in.MaxPerDay, in.Feed, in.Live, in.Events, in.Replies, in.Reels); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, a.loadPrefs(r.Context(), uid(r)))
}

// PushStatus مشخص می‌کند این دستگاه (endpoint) برای کاربر ثبت شده است یا نه.
func (a *App) PushStatus(w http.ResponseWriter, r *http.Request) {
	var in subIn
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	var n int
	a.DB.QueryRow(r.Context(), `SELECT count(*) FROM push_subs WHERE endpoint=$1 AND user_id=$2`, in.Endpoint, uid(r)).Scan(&n)
	p := a.loadPrefs(r.Context(), uid(r))
	p.Registered = n > 0
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, p)
}

func (a *App) PushTest(w http.ResponseWriter, r *http.Request) {
	if !a.rateLimit(r.Context(), fmt.Sprintf("pushtest:%d", uid(r)), 3, time.Hour) {
		httpErr(w, 429, "حداکثر ۳ اعلان آزمایشی در ساعت")
		return
	}
	n := a.sendToUser(r.Context(), uid(r), pushMsg{Title: "اعلان آزمایشی Plan3", Body: "اعلان‌ها روی این دستگاه فعال است.", URL: "/library?tab=follows", Tag: "test"})
	if n == 0 {
		httpErr(w, 502, "ارسال ناموفق بود؛ دستگاهی ثبت نشده یا سرویس اعلان در دسترس نیست")
		return
	}
	writeJSON(w, 200, map[string]int{"sent": n})
}

func (a *App) PushAdminStats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var subs, users int
	a.DB.QueryRow(ctx, `SELECT count(*),count(DISTINCT user_id) FROM push_subs`).Scan(&subs, &users)
	day := time.Now().In(irst).Format("20060102")
	sent, _ := a.RDB.Get(ctx, "push:sent:"+day).Int64()
	failed, _ := a.RDB.Get(ctx, "push:fail:"+day).Int64()
	pub, _, err := a.vapid(ctx)
	writeJSON(w, 200, map[string]any{"subscriptions": subs, "users": users, "sent_today": sent, "failed_today": failed, "vapid_ok": err == nil, "vapid_public": pub})
}

// ---------- ارسال ----------

type pushMsg struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Icon  string `json:"icon,omitempty"`
	Image string `json:"image,omitempty"`
	Tag   string `json:"tag,omitempty"`
}

func (a *App) sendToUser(ctx context.Context, u int64, m pushMsg) int {
	rows, err := a.DB.Query(ctx, `SELECT id,endpoint,p256dh,auth FROM push_subs WHERE user_id=$1`, u)
	if err != nil {
		return 0
	}
	type sub struct {
		id                    int64
		endpoint, p256dh, auth string
	}
	var subs []sub
	for rows.Next() {
		var s sub
		if rows.Scan(&s.id, &s.endpoint, &s.p256dh, &s.auth) == nil {
			subs = append(subs, s)
		}
	}
	rows.Close()
	if m.Icon == "" {
		m.Icon = "/icons/icon-192.png"
	}
	payload, _ := json.Marshal(m)
	sent := 0
	for _, s := range subs {
		if a.sendOne(ctx, s.id, s.endpoint, s.p256dh, s.auth, payload, m.Tag) {
			sent++
		}
	}
	return sent
}

func (a *App) sendOne(ctx context.Context, id int64, endpoint, p256dh, auth string, payload []byte, tag string) bool {
	pub, pri, err := a.vapid(ctx)
	if err != nil {
		return false
	}
	// نوع اعلان، زمان ماندگاری و اولویت را تعیین می‌کند: پخش زنده زود بی‌اعتبار می‌شود
	topic, ttl, urgency := "feed", 6*3600, "low"
	switch {
	case tag == "test":
		topic = "test"
	case strings.HasPrefix(tag, "live"):
		topic, ttl, urgency = "live", 600, "high"
	case tag == "event":
		topic, ttl, urgency = "event", 4*3600, "normal"
	case strings.HasPrefix(tag, "reel"):
		topic, ttl, urgency = "reel", 12*3600, "low"
	case tag == "reply":
		topic, ttl, urgency = "reply", 24*3600, "normal"
	}
	day := time.Now().In(irst).Format("20060102")
	resp, err := webpush.SendNotification(payload, &webpush.Subscription{Endpoint: endpoint, Keys: webpush.Keys{P256dh: p256dh, Auth: auth}},
		&webpush.Options{HTTPClient: pushHTTP, Subscriber: a.pushSubject(), VAPIDPublicKey: pub, VAPIDPrivateKey: pri, TTL: ttl, Urgency: webpush.Urgency(urgency), Topic: topic})
	if err != nil {
		a.RDB.Incr(ctx, "push:fail:"+day)
		return false
	}
	io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<10))
	resp.Body.Close()
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		a.DB.Exec(ctx, `UPDATE push_subs SET last_ok_at=now(),fails=0 WHERE id=$1`, id)
		a.RDB.Incr(ctx, "push:sent:"+day)
		a.RDB.Expire(ctx, "push:sent:"+day, 8*24*time.Hour)
		return true
	case resp.StatusCode == 404 || resp.StatusCode == 410:
		a.DB.Exec(ctx, `DELETE FROM push_subs WHERE id=$1`, id) // اشتراک منقضی یا لغوشده
	case resp.StatusCode == 429 || resp.StatusCode >= 500:
		// خطای موقت سرویس؛ اشتراک حفظ می‌شود
	default:
		a.DB.Exec(ctx, `UPDATE push_subs SET fails=fails+1 WHERE id=$1`, id)
		a.DB.Exec(ctx, `DELETE FROM push_subs WHERE id=$1 AND fails>=5`, id)
	}
	a.RDB.Incr(ctx, "push:fail:"+day)
	a.RDB.Expire(ctx, "push:fail:"+day, 8*24*time.Hour)
	return false
}
