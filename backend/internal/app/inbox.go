package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

var orderStatusFa = map[string]string{
	"pending": "در انتظار بررسی", "paid": "پرداخت‌شده", "processing": "در حال انجام", "in_progress": "در حال انجام",
	"done": "انجام‌شده", "completed": "انجام‌شده", "delivered": "تحویل‌شده", "rejected": "ردشده", "cancelled": "لغوشده", "canceled": "لغوشده",
}

// notifText متن اعلان‌های قدیمی (سفارش و پرداخت) را از نوع و داده آن‌ها می‌سازد.
func notifText(kind string, p map[string]any) (title, body, url string) {
	switch kind {
	case "order_created":
		return "سفارش شما ثبت شد", "پس از بررسی، وضعیت آن را همین‌جا می‌بینید.", "/library"
	case "order_updated":
		st, _ := p["status"].(string)
		if fa, ok := orderStatusFa[st]; ok {
			st = fa
		}
		return "وضعیت سفارش تغییر کرد", "وضعیت جدید: " + st, "/library"
	case "payment_ok":
		return "پرداخت شما موفق بود", "", "/library"
	}
	return "اعلان جدید", "", ""
}

// notify اعلان درون‌سایتی ساده (سفارش، پرداخت) را ثبت می‌کند.
func (a *App) notify(ctx context.Context, userID int64, kind string, payload map[string]any) {
	b, _ := json.Marshal(payload)
	t, body, url := notifText(kind, payload)
	a.DB.Exec(ctx, `INSERT INTO notifications(user_id,kind,payload,title,body,url) VALUES($1,$2,$3::jsonb,$4,NULLIF($5,''),NULLIF($6,''))`, userID, kind, string(b), t, body, url)
}

// addNotif اعلان درون‌سایتی با کلید یکتا (ثبت دوباره، نادیده گرفته می‌شود).
func (a *App) addNotif(ctx context.Context, userID int64, kind, title, body, url, dedupe string) {
	a.DB.Exec(ctx, `INSERT INTO notifications(user_id,kind,title,body,url,dedupe_key) VALUES($1,$2,$3,NULLIF($4,''),NULLIF($5,''),NULLIF($6,'')) ON CONFLICT DO NOTHING`,
		userID, kind, title, body, url, dedupe)
}

// ---------- API ----------

func (a *App) Notifications(w http.ResponseWriter, r *http.Request) {
	ctx, u := r.Context(), uid(r)
	limit := intParam(r.URL.Query().Get("limit"), 30, 1, 50)
	cursor := cursorParam(r)
	onlyUnread := r.URL.Query().Get("filter") == "unread"
	rows, err := a.rowsJSON(ctx, `SELECT id,kind,COALESCE(title,'') AS title,COALESCE(body,'') AS body,COALESCE(url,'') AS url,payload,is_read AS read,created_at
FROM notifications WHERE user_id=$1 AND ($2::bigint=0 OR id<$2) AND (NOT $3::boolean OR NOT is_read) ORDER BY id DESC LIMIT $4`, u, cursor, onlyUnread, limit+1)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var next *int64
	if len(rows) > limit {
		rows = rows[:limit]
		n, _ := rows[limit-1]["id"].(int64)
		next = &n
	}
	for _, x := range rows {
		if x["title"] == "" {
			p, _ := x["payload"].(map[string]any)
			kind, _ := x["kind"].(string)
			x["title"], x["body"], x["url"] = notifText(kind, p)
		}
		delete(x, "payload")
	}
	var unread int
	a.DB.QueryRow(ctx, `SELECT count(*) FROM (SELECT 1 FROM notifications WHERE user_id=$1 AND NOT is_read LIMIT 100) t`, u).Scan(&unread)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]any{"items": rows, "next_cursor": next, "unread": unread})
}

func (a *App) NotificationsCount(w http.ResponseWriter, r *http.Request) {
	var n int
	a.DB.QueryRow(r.Context(), `SELECT count(*) FROM (SELECT 1 FROM notifications WHERE user_id=$1 AND NOT is_read LIMIT 100) t`, uid(r)).Scan(&n)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]int{"count": n})
}

// ReadNotifications: بدون بدنه یا با all=true همه را خوانده می‌کند؛ با ids فقط همان‌ها را.
func (a *App) ReadNotifications(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDs []int64 `json:"ids"`
		All bool    `json:"all"`
	}
	decode(r, &in)
	if in.All || len(in.IDs) == 0 {
		a.DB.Exec(r.Context(), `UPDATE notifications SET is_read=true WHERE user_id=$1 AND NOT is_read`, uid(r))
	} else {
		if len(in.IDs) > 100 {
			in.IDs = in.IDs[:100]
		}
		a.DB.Exec(r.Context(), `UPDATE notifications SET is_read=true WHERE user_id=$1 AND id = ANY($2) AND NOT is_read`, uid(r), in.IDs)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DeleteNotification(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM notifications WHERE id=$1 AND user_id=$2`, pid(r, "id"), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) ClearReadNotifications(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM notifications WHERE user_id=$1 AND is_read`, uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// PurgeNotifications اعلان‌های قدیمی‌تر از ۹۰ روز را پاک می‌کند.
func (a *App) PurgeNotifications(ctx context.Context) {
	a.DB.Exec(ctx, `DELETE FROM notifications WHERE created_at < now() - interval '90 days'`)
}

// ---------- ساخت اعلان‌های درون‌سایتی برای رویدادها ----------

func (a *App) inboxLive(ctx context.Context, channelID int64, title, body, url string) {
	key := fmt.Sprintf("live:%d:%d", channelID, time.Now().Unix()/1800)
	a.DB.Exec(ctx, `INSERT INTO notifications(user_id,kind,title,body,url,dedupe_key)
SELECT f.user_id,'live',$2,$3,$4,$5 FROM follows f LEFT JOIN push_prefs p ON p.user_id=f.user_id
WHERE f.target_type='channel' AND f.target_id=$1 AND COALESCE(p.live,true)
ON CONFLICT DO NOTHING`, channelID, title, body, url, key)
}

func (a *App) inboxEvent(ctx context.Context, e eventRow, title, body, url string) {
	key := fmt.Sprintf("event:%d:%s", e.ID, time.Now().In(irst).Format("20060102"))
	a.DB.Exec(ctx, `INSERT INTO notifications(user_id,kind,title,body,url,dedupe_key)
SELECT u.user_id,'event',$1,NULLIF($2,''),$3,$4 FROM (
  SELECT p.user_id FROM push_prefs p WHERE p.events='all'
  UNION
  SELECT f.user_id FROM follows f JOIN categories c ON c.id=f.target_id LEFT JOIN push_prefs p ON p.user_id=f.user_id
  WHERE f.target_type IN ('topic','style','occasion','speech_topic') AND $5::text<>'' AND c.slug=$5 AND COALESCE(p.events,'all')<>'off'
) u ON CONFLICT DO NOTHING`, title, body, url, key, e.CategorySlug)
}
