package app

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

const (
	commentMax     = 2000
	commentPerPage = 20
	editWindow     = 15 * time.Minute
)

// نشانه‌های هرزنامه: لینک، نام کاربری شبکه‌های اجتماعی، شماره موبایل یا دامنه
var spamRe = regexp.MustCompile(`(?i)(https?://|www\.|t\.me/|telegram\.me|wa\.me|instagram\.com|@[a-z0-9_]{4,}|\b[a-z0-9-]{2,}\.(com|ir|net|org|info|ru|xyz|top|cc|me|co|app|link|click|shop)\b|(\+?98|0)9\d{9})`)

// فقط ارقام و حروف عربی یکسان می‌شوند؛ نشانه‌گذاری حفظ می‌ماند تا نشانی‌ها قابل تشخیص باشند.
func hasSpamSignal(s string) bool { return spamRe.MatchString(faNorm.Replace(s)) }

// cleanText متن کاربر را پاک‌سازی می‌کند: نویسه‌های کنترلی، فاصله‌های اضافه و خط خالی پیاپی.
func cleanText(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '\n' || r == '\t' {
			return r
		}
		if unicode.IsControl(r) || r == '\u202e' || r == '\u202d' || r == '\ufeff' {
			return -1
		}
		return r
	}, s)
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = regexp.MustCompile(`\n{3,}`).ReplaceAllString(s, "\n\n")
	return strings.TrimSpace(s)
}

func isAdminReq(r *http.Request) bool {
	c, ok := r.Context().Value(claimsKey).(*Claims)
	return ok && c.Role == "admin"
}

// ---------- امتیازدهی ----------

type ratingOut struct {
	Avg   float64 `json:"avg"`
	Count int     `json:"count"`
	Dist  [5]int  `json:"dist"`
	Mine  int     `json:"mine"`
}

func (a *App) ratingDist(ctx context.Context, mediaID int64) [5]int {
	key := fmt.Sprintf("rating:dist:%d", mediaID)
	var d [5]int
	if raw, err := a.RDB.Get(ctx, key).Bytes(); err == nil && json.Unmarshal(raw, &d) == nil {
		return d
	}
	rows, err := a.DB.Query(ctx, `SELECT value,count(*) FROM ratings WHERE media_id=$1 GROUP BY value`, mediaID)
	if err == nil {
		for rows.Next() {
			var v, n int
			if rows.Scan(&v, &n) == nil && v >= 1 && v <= 5 {
				d[v-1] = n
			}
		}
		rows.Close()
	}
	b, _ := json.Marshal(d)
	a.RDB.Set(ctx, key, b, 2*time.Minute)
	return d
}

func (a *App) ratingFor(ctx context.Context, mediaID, user int64) (ratingOut, bool) {
	var sum, cnt int
	if a.DB.QueryRow(ctx, `SELECT rating_sum,rating_count FROM media WHERE id=$1 AND status='published'`, mediaID).Scan(&sum, &cnt) != nil {
		return ratingOut{}, false
	}
	out := ratingOut{Count: cnt, Dist: a.ratingDist(ctx, mediaID)}
	if cnt > 0 {
		out.Avg = math.Round(float64(sum)/float64(cnt)*10) / 10
	}
	if user > 0 {
		a.DB.QueryRow(ctx, `SELECT value FROM ratings WHERE user_id=$1 AND media_id=$2`, user, mediaID).Scan(&out.Mine)
	}
	return out, true
}

func (a *App) RatingGet(w http.ResponseWriter, r *http.Request) {
	id, ok := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	u := optUID(r)
	out, ok := a.ratingFor(r.Context(), id, u)
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	w.Header().Set("Vary", "Cookie")
	if u > 0 {
		w.Header().Set("Cache-Control", "private, no-store")
	} else {
		w.Header().Set("Cache-Control", "public, s-maxage=60")
	}
	writeJSON(w, 200, out)
}

func (a *App) RatingPut(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Value int `json:"value"`
	}
	id, ok := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !ok || !decode(r, &in) || in.Value < 1 || in.Value > 5 {
		httpErr(w, 400, "امتیاز باید بین ۱ تا ۵ باشد")
		return
	}
	u := uid(r)
	if !a.rateLimit(r.Context(), fmt.Sprintf("rate:%d", u), 40, time.Hour) {
		httpErr(w, 429, "تعداد امتیازدهی‌ها زیاد است؛ کمی بعد دوباره تلاش کنید")
		return
	}
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(r.Context())
	// قفل سبک برای هر (کاربر، اثر) تا دو درخواست هم‌زمان، شمارنده را دوبار نیفزایند
	if _, err := tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, fmt.Sprintf("rate:%d:%d", u, id)); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var old int
	hadOld := tx.QueryRow(r.Context(), `SELECT value FROM ratings WHERE user_id=$1 AND media_id=$2`, u, id).Scan(&old) == nil
	if _, err := tx.Exec(r.Context(), `INSERT INTO ratings(user_id,media_id,value) VALUES($1,$2,$3)
ON CONFLICT (user_id,media_id) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, u, id, in.Value); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	dc := 1
	if hadOld {
		dc = 0
	}
	if _, err := tx.Exec(r.Context(), `UPDATE media SET rating_sum=rating_sum+$2, rating_count=rating_count+$3 WHERE id=$1`, id, in.Value-old, dc); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.RDB.Del(r.Context(), fmt.Sprintf("rating:dist:%d", id))
	out, _ := a.ratingFor(r.Context(), id, u)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, out)
}

func (a *App) RatingDelete(w http.ResponseWriter, r *http.Request) {
	id, ok := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	u := uid(r)
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(r.Context())
	tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, fmt.Sprintf("rate:%d:%d", u, id))
	var old int
	if tx.QueryRow(r.Context(), `DELETE FROM ratings WHERE user_id=$1 AND media_id=$2 RETURNING value`, u, id).Scan(&old) == nil {
		tx.Exec(r.Context(), `UPDATE media SET rating_sum=rating_sum-$2, rating_count=rating_count-1 WHERE id=$1`, id, old)
	}
	tx.Commit(r.Context())
	a.RDB.Del(r.Context(), fmt.Sprintf("rating:dist:%d", id))
	out, _ := a.ratingFor(r.Context(), id, u)
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, out)
}

// TopRated آثار با بیشترین امتیاز (میانگین وزنی بیزی تا اثر با یک رأی بالا نیاید).
func (a *App) TopRated(w http.ResponseWriter, r *http.Request) {
	limit := intParam(r.URL.Query().Get("limit"), 12, 1, 48)
	kind := r.URL.Query().Get("kind")
	a.cached(w, r, 600*time.Second, func() (any, int) {
		sql := `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug,
round(m.rating_sum::numeric/m.rating_count,1) AS rating_avg,m.rating_count
FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id WHERE m.status='published' AND m.rating_count>=3`
		args := []any{}
		if kind == "audio" || kind == "video" {
			args = append(args, kind)
			sql += fmt.Sprintf(" AND m.kind=$%d", len(args))
		}
		args = append(args, limit)
		sql += fmt.Sprintf(" ORDER BY (m.rating_sum + 20.0) / (m.rating_count + 5.0) DESC LIMIT $%d", len(args))
		rows, err := a.rowsJSON(r.Context(), sql, args...)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return rows, 200
	})
}

// TopViewed پربازدیدترین آثار منتشرشده (برای زبانه «پربازدیدترین» صفحه اصلی)
func (a *App) TopViewed(w http.ResponseWriter, r *http.Request) {
	limit := intParam(r.URL.Query().Get("limit"), 12, 1, 48)
	kind := r.URL.Query().Get("kind")
	a.cached(w, r, 600*time.Second, func() (any, int) {
		sql := `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug,
CASE WHEN m.rating_count>0 THEN round(m.rating_sum::numeric/m.rating_count,1) ELSE 0 END AS rating_avg,m.rating_count
FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id WHERE m.status='published' AND m.views>0`
		args := []any{}
		if kind == "audio" || kind == "video" {
			args = append(args, kind)
			sql += fmt.Sprintf(" AND m.kind=$%d", len(args))
		}
		args = append(args, limit)
		sql += fmt.Sprintf(" ORDER BY m.views DESC, m.id DESC LIMIT $%d", len(args))
		rows, err := a.rowsJSON(r.Context(), sql, args...)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return rows, 200
	})
}

// ---------- نظرات ----------

const userNameSQL = `COALESCE(NULLIF(u.display_name,''), 'کاربر ' || (1000 + (u.id * 7919) % 9000)::text)`

func (a *App) CommentsList(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := chi.URLParam(r, "slug")
	var id int64
	var locked bool
	if a.DB.QueryRow(ctx, `SELECT id,comments_locked FROM media WHERE slug=$1 AND status='published'`, slug).Scan(&id, &locked) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	u := optUID(r)
	page := intParam(r.URL.Query().Get("page"), 1, 1, 500)
	order := "c.id DESC"
	topSort := r.URL.Query().Get("sort") == "top"
	if topSort {
		order = "likes DESC, c.id DESC"
	}
	// لینک اعلان پاسخ (?c=): صفحه‌ای را باز کن که نظر اصلیِ آن پاسخ در آن است
	var focusRoot int64
	if f := r.URL.Query().Get("focus"); f != "" && !topSort {
		if fid, err := strconv.ParseInt(f, 10, 64); err == nil {
			var root int64
			var rpin bool
			if a.DB.QueryRow(ctx, `SELECT COALESCE(p.id,c.id),COALESCE(p.pinned,c.pinned) FROM comments c LEFT JOIN comments p ON p.id=c.parent_id
WHERE c.id=$1 AND c.media_id=$2 AND c.status='approved'`, fid, id).Scan(&root, &rpin) == nil {
				var before int
				a.DB.QueryRow(ctx, `SELECT count(*) FROM comments WHERE media_id=$1 AND status='approved' AND parent_id IS NULL
AND ((pinned AND NOT $3) OR (pinned=$3 AND id>$2))`, id, root, rpin).Scan(&before)
				if pg := before/commentPerPage + 1; pg <= 500 {
					page, focusRoot = pg, root
				}
			}
		}
	}
	var top, all int
	a.DB.QueryRow(ctx, `SELECT count(*) FILTER (WHERE parent_id IS NULL),count(*) FROM comments WHERE media_id=$1 AND status='approved'`, id).Scan(&top, &all)
	sel := `c.id,c.body,c.pinned,c.created_at,c.edited_at,c.user_id,` + userNameSQL + ` AS user_name,(u.role='admin') AS is_staff,
(SELECT count(*) FROM likes l WHERE l.target_type='comment' AND l.target_id=c.id) AS likes,
EXISTS(SELECT 1 FROM likes l WHERE l.target_type='comment' AND l.target_id=c.id AND l.user_id=$2) AS liked`
	items, err := a.rowsJSON(ctx, `SELECT `+sel+` FROM comments c JOIN users u ON u.id=c.user_id
WHERE c.media_id=$1 AND c.status='approved' AND c.parent_id IS NULL ORDER BY c.pinned DESC, `+order+` LIMIT $3 OFFSET $4`, id, u, commentPerPage, (page-1)*commentPerPage)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	index := map[int64]map[string]any{}
	ids := []int64{}
	for _, c := range items {
		cid, _ := c["id"].(int64)
		index[cid] = c
		ids = append(ids, cid)
		c["replies"] = []map[string]any{}
	}
	if len(ids) > 0 {
		reps, err := a.rowsJSON(ctx, `SELECT `+sel+`,c.parent_id FROM comments c JOIN users u ON u.id=c.user_id
WHERE c.parent_id = ANY($1) AND c.status='approved' ORDER BY c.id ASC LIMIT 400`, ids, u)
		if err == nil {
			for _, rp := range reps {
				if pid_, ok := rp["parent_id"].(int64); ok && index[pid_] != nil {
					index[pid_]["replies"] = append(index[pid_]["replies"].([]map[string]any), rp)
				}
			}
		}
	}
	all_ := append([]map[string]any{}, items...)
	for _, c := range items {
		all_ = append(all_, c["replies"].([]map[string]any)...)
	}
	for _, c := range all_ {
		cu, _ := c["user_id"].(int64)
		c["mine"] = u > 0 && cu == u
		delete(c, "user_id")
	}
	w.Header().Set("Vary", "Cookie")
	if u > 0 {
		w.Header().Set("Cache-Control", "private, no-store")
	} else {
		w.Header().Set("Cache-Control", "public, s-maxage=30")
	}
	writeJSON(w, 200, map[string]any{"items": items, "total": all, "top_total": top, "page": page, "pages": (top + commentPerPage - 1) / commentPerPage, "locked": locked, "focus_root": focusRoot})
}

// PostComment ثبت نظر: کاربر معتمد یا مدیر مستقیم منتشر می‌شود؛ بقیه (و هر نظر مشکوک به هرزنامه) در صف بررسی می‌روند.
func (a *App) PostComment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		Body     string `json:"body"`
		ParentID *int64 `json:"parent_id"`
	}
	mediaID := pid(r, "id")
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	body := cleanText(in.Body)
	if n := utf8.RuneCountInString(body); n < 2 || n > commentMax {
		httpErr(w, 400, "نظر باید بین ۲ تا ۲۰۰۰ نویسه باشد")
		return
	}
	u := uid(r)
	var locked bool
	if a.DB.QueryRow(ctx, `SELECT comments_locked FROM media WHERE id=$1 AND status='published'`, mediaID).Scan(&locked) != nil {
		httpErr(w, 404, "اثر یافت نشد")
		return
	}
	if locked {
		httpErr(w, 403, "نظرات این اثر بسته است")
		return
	}
	var banned *time.Time
	a.DB.QueryRow(ctx, `SELECT comment_ban_until FROM users WHERE id=$1`, u).Scan(&banned)
	if banned != nil && banned.After(time.Now()) {
		httpErr(w, 403, "امکان ثبت نظر برای حساب شما موقتاً محدود شده است")
		return
	}
	if !a.rateLimit(ctx, fmt.Sprintf("cmt:min:%d", u), 3, time.Minute) || !a.rateLimit(ctx, fmt.Sprintf("cmt:day:%d", u), 40, 24*time.Hour) {
		httpErr(w, 429, "نظرهای پیاپی ممکن نیست؛ کمی صبر کنید")
		return
	}
	var dup bool
	a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM comments WHERE user_id=$1 AND media_id=$2 AND body=$3 AND created_at > now()-interval '24 hours')`, u, mediaID, body).Scan(&dup)
	if dup {
		httpErr(w, 409, "این نظر را قبلاً ثبت کرده‌اید")
		return
	}
	// پاسخ به پاسخ، زیر نظر اصلی قرار می‌گیرد (حداکثر یک سطح تو در تو)
	var parent *int64
	if in.ParentID != nil {
		var pm int64
		var pp *int64
		var ps string
		if a.DB.QueryRow(ctx, `SELECT media_id,parent_id,status FROM comments WHERE id=$1`, *in.ParentID).Scan(&pm, &pp, &ps) != nil || pm != mediaID || ps != "approved" {
			httpErr(w, 400, "نظر مورد پاسخ پیدا نشد")
			return
		}
		if pp != nil {
			parent = pp
		} else {
			parent = in.ParentID
		}
	}
	status, flag := "approved", ""
	if !isAdminReq(r) {
		if hasSpamSignal(body) {
			status, flag = "pending", "link"
		} else {
			var approved, rejected int
			a.DB.QueryRow(ctx, `SELECT count(*) FILTER (WHERE status='approved'),count(*) FILTER (WHERE status='rejected' AND created_at > now()-interval '30 days') FROM comments WHERE user_id=$1`, u).Scan(&approved, &rejected)
			if approved < 3 || rejected > 0 {
				status, flag = "pending", "new_user"
			}
		}
	}
	var cid int64
	if err := a.DB.QueryRow(ctx, `INSERT INTO comments(media_id,user_id,parent_id,body,status,flag) VALUES($1,$2,$3,$4,$5,NULLIF($6,'')) RETURNING id`,
		mediaID, u, parent, body, status, flag).Scan(&cid); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	if status == "approved" && parent != nil {
		a.RDB.RPush(ctx, "queue:notify:reply", cid)
	}
	writeJSON(w, 201, map[string]any{"id": cid, "status": status})
}

func (a *App) EditComment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		Body string `json:"body"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	body := cleanText(in.Body)
	if n := utf8.RuneCountInString(body); n < 2 || n > commentMax {
		httpErr(w, 400, "نظر باید بین ۲ تا ۲۰۰۰ نویسه باشد")
		return
	}
	var owner int64
	var status string
	var created time.Time
	if a.DB.QueryRow(ctx, `SELECT user_id,status,created_at FROM comments WHERE id=$1`, pid(r, "id")).Scan(&owner, &status, &created) != nil || owner != uid(r) || (status != "approved" && status != "pending") {
		httpErr(w, 404, "یافت نشد")
		return
	}
	if status == "approved" && time.Since(created) > editWindow {
		httpErr(w, 403, "مهلت ویرایش (۱۵ دقیقه) تمام شده است")
		return
	}
	newStatus, flag := status, ""
	if !isAdminReq(r) && hasSpamSignal(body) {
		newStatus, flag = "pending", "link"
	}
	a.DB.Exec(ctx, `UPDATE comments SET body=$2,status=$3,flag=COALESCE(NULLIF($4,''),flag),edited_at=now() WHERE id=$1`, pid(r, "id"), body, newStatus, flag)
	writeJSON(w, 200, map[string]string{"status": newStatus})
}

func (a *App) DeleteComment(w http.ResponseWriter, r *http.Request) {
	tag, _ := a.DB.Exec(r.Context(), `UPDATE comments SET status='deleted' WHERE id=$1 AND user_id=$2 AND status IN ('approved','pending')`, pid(r, "id"), uid(r))
	if tag.RowsAffected() == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// Report گزارش محتوا با محدودیت تعداد و جلوگیری از گزارش تکراری؛ نظری که ۳ گزارش مستقل بگیرد، دوباره به صف بررسی می‌رود.
func (a *App) Report(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		Type   string `json:"target_type"`
		ID     int64  `json:"target_id"`
		Reason string `json:"reason"`
	}
	if !decode(r, &in) || in.ID <= 0 || (in.Type != "media" && in.Type != "comment" && in.Type != "reel") {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	u := uid(r)
	if !a.rateLimit(ctx, fmt.Sprintf("report:%d", u), 10, time.Hour) {
		httpErr(w, 429, "تعداد گزارش‌ها زیاد است")
		return
	}
	reason := clip(cleanText(in.Reason), 300)
	a.DB.Exec(ctx, `INSERT INTO reports(user_id,target_type,target_id,reason) SELECT $1,$2,$3,$4
WHERE NOT EXISTS (SELECT 1 FROM reports WHERE user_id=$1 AND target_type=$2 AND target_id=$3)`, u, in.Type, in.ID, reason)
	if in.Type == "comment" {
		var n int
		a.DB.QueryRow(ctx, `SELECT count(DISTINCT user_id) FROM reports WHERE target_type='comment' AND target_id=$1`, in.ID).Scan(&n)
		if n >= 3 {
			a.DB.Exec(ctx, `UPDATE comments SET status='pending',flag='reports' WHERE id=$1 AND status='approved'`, in.ID)
		}
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ---------- نمایه (نام نمایشی) ----------

func (a *App) ProfileGet(w http.ResponseWriter, r *http.Request) {
	var name *string
	a.DB.QueryRow(r.Context(), `SELECT display_name FROM users WHERE id=$1`, uid(r)).Scan(&name)
	def := ""
	a.DB.QueryRow(r.Context(), `SELECT 'کاربر ' || (1000 + (id * 7919) % 9000)::text FROM users WHERE id=$1`, uid(r)).Scan(&def)
	n := ""
	if name != nil {
		n = *name
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]string{"display_name": n, "default_name": def})
}

func (a *App) ProfilePut(w http.ResponseWriter, r *http.Request) {
	var in struct {
		DisplayName string `json:"display_name"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	name := strings.Join(strings.Fields(cleanText(in.DisplayName)), " ")
	if n := utf8.RuneCountInString(name); name != "" && (n < 2 || n > 30 || hasSpamSignal(name) || strings.ContainsAny(name, "<>")) {
		httpErr(w, 400, "نام نمایشی باید ۲ تا ۳۰ نویسه و بدون لینک یا شماره باشد")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE users SET display_name=NULLIF($2,'') WHERE id=$1`, uid(r), name)
	writeJSON(w, 200, map[string]string{"display_name": name})
}

// ---------- مدیریت ----------

func (a *App) AdminBanCommenter(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Days int `json:"days"`
	}
	if !decode(r, &in) || in.Days < 0 || in.Days > 3650 {
		httpErr(w, 400, "days باید بین ۰ تا ۳۶۵۰ باشد")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE users SET comment_ban_until = CASE WHEN $2 > 0 THEN now() + make_interval(days => $2) ELSE NULL END WHERE id=$1`, pid(r, "id"), in.Days)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminLockComments(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Locked bool `json:"locked"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE media SET comments_locked=$2 WHERE id=$1`, pid(r, "id"), in.Locked)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
