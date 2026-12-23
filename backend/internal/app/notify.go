package app

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type pushItem struct {
	ID                       int64
	Slug, Title, Cover       string
	Artist, Hayat, Poet      string
	ArtistID, HayatID, PoetID int64
	Cats                     []int64
}

func inQuiet(hour, start, end int) bool {
	if start == end {
		return false
	}
	if start < end {
		return hour >= start && hour < end
	}
	return hour >= start || hour < end
}

func (a *App) loadPushItems(ctx context.Context, ids []int64) ([]*pushItem, error) {
	rows, err := a.DB.Query(ctx, `SELECT m.id,m.slug,m.title,COALESCE(m.cover_url,''),COALESCE(m.artist_id,0),COALESCE(m.hayat_id,0),COALESCE(l.poet_id,0),
COALESCE(ar.name,''),COALESCE(hy.name,''),COALESCE(po.name,''),
COALESCE((SELECT array_agg(mc.category_id) FROM media_categories mc WHERE mc.media_id=m.id),'{}')
FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id LEFT JOIN hayats hy ON hy.id=m.hayat_id
LEFT JOIN lyrics l ON l.media_id=m.id LEFT JOIN poets po ON po.id=l.poet_id
WHERE m.id = ANY($1) AND m.status='published' ORDER BY m.id`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*pushItem
	for rows.Next() {
		it := &pushItem{}
		if err := rows.Scan(&it.ID, &it.Slug, &it.Title, &it.Cover, &it.ArtistID, &it.HayatID, &it.PoetID, &it.Artist, &it.Hayat, &it.Poet, &it.Cats); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// followersOf کاربرانی را برمی‌گرداند که دنبال‌کننده مداح، شاعر، هیئت یا موضوع این اثر هستند و دستگاه ثبت‌شده دارند.
func (a *App) followersOf(ctx context.Context, it *pushItem) ([]int64, error) {
	rows, err := a.DB.Query(ctx, `SELECT u.user_id FROM (
SELECT user_id FROM follows WHERE target_type='artist' AND (target_id=$1 OR target_id IN (SELECT artist_id FROM media_artists WHERE media_id=$5))
UNION SELECT user_id FROM follows WHERE target_type='hayat' AND (target_id=$2 OR target_id IN (SELECT hayat_id FROM media_hayats WHERE media_id=$5))
UNION SELECT user_id FROM follows WHERE target_type='poet' AND (target_id=$3 OR target_id IN (SELECT poet_id FROM media_poets WHERE media_id=$5))
UNION SELECT user_id FROM follows WHERE target_type IN ('topic','style','occasion','speech_topic') AND target_id = ANY($4)
) u WHERE EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id=u.user_id)`, it.ArtistID, it.HayatID, it.PoetID, it.Cats, it.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			out = append(out, id)
		}
	}
	return out, rows.Err()
}

func buildPushMsg(items []*pushItem) pushMsg {
	if len(items) == 1 {
		it := items[0]
		who := it.Artist
		if who == "" {
			who = it.Poet
		}
		if who == "" {
			who = it.Hayat
		}
		return pushMsg{Title: "اثر تازه: " + clip(it.Title, 60), Body: who, URL: "/m/" + it.Slug, Image: it.Cover, Tag: "feed"}
	}
	var names []string
	for i, it := range items {
		if i == 2 {
			break
		}
		names = append(names, clip(it.Title, 40))
	}
	body := strings.Join(names, "، ")
	if len(items) > 2 {
		body += " و ..."
	}
	return pushMsg{Title: fmt.Sprintf("%s اثر تازه از دنبال‌شده‌ها", faDigits(len(items))), Body: body, URL: "/library?tab=feed", Tag: "feed"}
}

var faRepl = strings.NewReplacer("0", "۰", "1", "۱", "2", "۲", "3", "۳", "4", "۴", "5", "۵", "6", "۶", "7", "۷", "8", "۸", "9", "۹")

func faDigits(n int) string { return faRepl.Replace(strconv.Itoa(n)) }

// deliver با رعایت تنظیمات کاربر (فعال بودن، ساعت سکوت، سقف روزانه) اعلان را می‌فرستد.
func (a *App) deliver(ctx context.Context, u int64, items []*pushItem) {
	p := a.loadPrefs(ctx, u)
	if !p.Enabled || !p.Feed || p.Devices == 0 || len(items) == 0 {
		return
	}
	now := time.Now().In(irst)
	if p.Quiet && inQuiet(now.Hour(), p.QuietStart, p.QuietEnd) {
		key := fmt.Sprintf("push:pending:%d", u)
		for _, it := range items {
			a.RDB.SAdd(ctx, key, it.ID)
		}
		a.RDB.Expire(ctx, key, 24*time.Hour)
		a.RDB.SAdd(ctx, "push:pending:users", u)
		return
	}
	capKey := fmt.Sprintf("push:day:%d:%s", u, now.Format("20060102"))
	n, _ := a.RDB.Incr(ctx, capKey).Result()
	if n == 1 {
		a.RDB.Expire(ctx, capKey, 36*time.Hour)
	}
	if int(n) > p.MaxPerDay {
		return
	}
	a.sendToUser(ctx, u, buildPushMsg(items))
}

// NotifyBatch برای آثار تازه‌منتشرشده، به دنبال‌کنندگان اعلان می‌فرستد (یک اعلان تجمیعی برای هر کاربر).
func (a *App) NotifyBatch(ctx context.Context, ids []int64) {
	items, err := a.loadPushItems(ctx, ids)
	if err != nil || len(items) == 0 {
		return
	}
	perUser := map[int64][]*pushItem{}
	for _, it := range items {
		us, err := a.followersOf(ctx, it)
		if err != nil {
			continue
		}
		for _, u := range us {
			perUser[u] = append(perUser[u], it)
		}
	}
	sem := make(chan struct{}, 8)
	var wg sync.WaitGroup
	for u, its := range perUser {
		wg.Add(1)
		sem <- struct{}{}
		go func(u int64, its []*pushItem) {
			defer wg.Done()
			defer func() { <-sem }()
			a.deliver(ctx, u, its)
		}(u, its)
	}
	wg.Wait()
}

// FlushPending اعلان‌های عقب‌افتاده در ساعت سکوت را پس از پایان آن، یک‌جا می‌فرستد.
func (a *App) FlushPending(ctx context.Context) {
	a.flushReplies(ctx)
	uids, _ := a.RDB.SMembers(ctx, "push:pending:users").Result()
	now := time.Now().In(irst)
	for _, s := range uids {
		u, err := strconv.ParseInt(s, 10, 64)
		if err != nil {
			a.RDB.SRem(ctx, "push:pending:users", s)
			continue
		}
		p := a.loadPrefs(ctx, u)
		if p.Quiet && inQuiet(now.Hour(), p.QuietStart, p.QuietEnd) {
			continue
		}
		key := fmt.Sprintf("push:pending:%d", u)
		raw, _ := a.RDB.SMembers(ctx, key).Result()
		a.RDB.Del(ctx, key)
		a.RDB.SRem(ctx, "push:pending:users", s)
		var ids []int64
		for _, r := range raw {
			if id, err := strconv.ParseInt(r, 10, 64); err == nil {
				ids = append(ids, id)
			}
		}
		if len(ids) == 0 {
			continue
		}
		items, err := a.loadPushItems(ctx, ids)
		if err != nil || len(items) == 0 {
			continue
		}
		a.deliver(ctx, u, items)
	}
}


// ---------- پخش زنده و مناسبت‌ها ----------

// quietNow: آیا اکنون در ساعت سکوت کاربر هستیم؟ (برای اعلان‌های زمان‌حساس، اعلان حذف می‌شود و عقب نمی‌افتد)
func quietNow(p pushPrefs) bool {
	return p.Quiet && inQuiet(time.Now().In(irst).Hour(), p.QuietStart, p.QuietEnd)
}

// dailyCap شمارنده روزانه یک نوع اعلان را می‌افزاید و می‌گوید هنوز در سقف هست یا نه.
func (a *App) dailyCap(ctx context.Context, kind string, u int64, max int64) bool {
	key := fmt.Sprintf("push:%s:%d:%s", kind, u, time.Now().In(irst).Format("20060102"))
	n, _ := a.RDB.Incr(ctx, key).Result()
	if n == 1 {
		a.RDB.Expire(ctx, key, 36*time.Hour)
	}
	return n <= max
}

func (a *App) forEachUser(ctx context.Context, ids []int64, fn func(u int64)) {
	sem := make(chan struct{}, 8)
	var wg sync.WaitGroup
	for _, u := range ids {
		wg.Add(1)
		sem <- struct{}{}
		go func(u int64) {
			defer wg.Done()
			defer func() { <-sem }()
			fn(u)
		}(u)
	}
	wg.Wait()
}

func (a *App) userIDs(ctx context.Context, sql string, args ...any) []int64 {
	rows, err := a.DB.Query(ctx, sql, args...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			out = append(out, id)
		}
	}
	return out
}

// NotifyLive به دنبال‌کنندگان کانال، شروع پخش زنده را اعلام می‌کند.
func (a *App) NotifyLive(ctx context.Context, channelID int64) {
	var slug, name, title, status string
	if a.DB.QueryRow(ctx, `SELECT slug,name,COALESCE(title_now,''),status FROM channels WHERE id=$1`, channelID).Scan(&slug, &name, &title, &status) != nil || status != "live" {
		return // در این فاصله قطع شده
	}
	head := title
	if head == "" {
		head = name
	}
	msg := pushMsg{Title: "پخش زنده: " + clip(head, 60), Body: name + " اکنون شروع شد", URL: "/live/" + slug, Tag: "live-" + slug}
	a.inboxLive(ctx, channelID, msg.Title, msg.Body, msg.URL)
	users := a.userIDs(ctx, `SELECT f.user_id FROM follows f JOIN push_prefs p ON p.user_id=f.user_id
WHERE f.target_type='channel' AND f.target_id=$1 AND p.enabled AND p.live AND EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id=f.user_id)`, channelID)
	a.forEachUser(ctx, users, func(u int64) {
		if quietNow(a.loadPrefs(ctx, u)) || !a.dailyCap(ctx, "live", u, 3) {
			return
		}
		a.sendToUser(ctx, u, msg)
	})
}

type eventRow struct {
	ID                                                int64
	Title, Occasion, Shamsi, Hijri, Desc, CategorySlug string
}

func (e eventRow) message(when string) pushMsg {
	prefix := map[string]string{"tomorrow": "مناسبت فردا: ", "today": "مناسبت امروز: "}[when]
	if prefix == "" {
		prefix = "مناسبت: "
	}
	var parts []string
	if e.Shamsi != "" {
		parts = append(parts, e.Shamsi)
	}
	if e.Hijri != "" {
		parts = append(parts, e.Hijri)
	}
	body := strings.Join(parts, " · ")
	if body == "" {
		body = clip(e.Desc, 80)
	}
	if body == "" {
		body = e.Occasion
	}
	url := "/calendar"
	if e.CategorySlug != "" {
		url = "/categories/" + e.CategorySlug
	}
	return pushMsg{Title: prefix + clip(e.Title, 60), Body: body, URL: url, Tag: "event"}
}

// NotifyEvent اعلان یک مناسبت را به کاربران علاقه‌مند می‌فرستد و تعداد گیرندگان را برمی‌گرداند.
func (a *App) NotifyEvent(ctx context.Context, e eventRow, when string) int {
	users := a.userIDs(ctx, `SELECT p.user_id FROM push_prefs p WHERE p.enabled AND p.events='all'
  AND EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id=p.user_id)
UNION
SELECT p.user_id FROM push_prefs p WHERE p.enabled AND p.events='followed' AND $1::text<>''
  AND EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id=p.user_id)
  AND EXISTS (SELECT 1 FROM follows f JOIN categories c ON c.id=f.target_id
              WHERE f.user_id=p.user_id AND f.target_type IN ('topic','style','occasion','speech_topic') AND c.slug=$1)`, e.CategorySlug)
	msg := e.message(when)
	a.inboxEvent(ctx, e, msg.Title, msg.Body, msg.URL)
	a.forEachUser(ctx, users, func(u int64) {
		if quietNow(a.loadPrefs(ctx, u)) || !a.dailyCap(ctx, "ev", u, 3) {
			return
		}
		a.sendToUser(ctx, u, msg)
	})
	return len(users)
}

// CheckEventReminders هر شب (۱۸ تا ۲۲ به وقت ایران) مناسبت‌های فردا را یک بار اعلام می‌کند.
func (a *App) CheckEventReminders(ctx context.Context) {
	now := time.Now().In(irst)
	if now.Hour() < 18 || now.Hour() >= 22 {
		return
	}
	tomorrow := now.AddDate(0, 0, 1).Format("2006-01-02")
	rows, err := a.DB.Query(ctx, `SELECT id,title,COALESCE(occasion,''),COALESCE(shamsi_label,''),COALESCE(hijri_label,''),COALESCE(description,''),COALESCE(category_slug,'')
FROM events WHERE event_date=$1::date`, tomorrow)
	if err != nil {
		return
	}
	var evs []eventRow
	for rows.Next() {
		var e eventRow
		if rows.Scan(&e.ID, &e.Title, &e.Occasion, &e.Shamsi, &e.Hijri, &e.Desc, &e.CategorySlug) == nil {
			evs = append(evs, e)
		}
	}
	rows.Close()
	for _, e := range evs {
		if ok, _ := a.RDB.SetNX(ctx, fmt.Sprintf("push:event:%d:%s", e.ID, tomorrow), 1, 48*time.Hour).Result(); ok {
			a.NotifyEvent(ctx, e, "tomorrow")
		}
	}
}

// AdminNotifyEvent ارسال دستی اعلان یک مناسبت (برای جلوگیری از ارسال تکراری، ۱۲ ساعت قفل می‌شود).
func (a *App) AdminNotifyEvent(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var e eventRow
	if a.DB.QueryRow(r.Context(), `SELECT id,title,COALESCE(occasion,''),COALESCE(shamsi_label,''),COALESCE(hijri_label,''),COALESCE(description,''),COALESCE(category_slug,'') FROM events WHERE id=$1`, id).
		Scan(&e.ID, &e.Title, &e.Occasion, &e.Shamsi, &e.Hijri, &e.Desc, &e.CategorySlug) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	var in struct {
		When string `json:"when"`
	}
	decode(r, &in)
	if ok, _ := a.RDB.SetNX(r.Context(), fmt.Sprintf("push:event:%d:manual", id), 1, 12*time.Hour).Result(); !ok {
		httpErr(w, 409, "اعلان این مناسبت در ۱۲ ساعت گذشته ارسال شده است")
		return
	}
	go a.NotifyEvent(context.Background(), e, in.When)
	writeJSON(w, 202, map[string]bool{"queued": true})
}


// ---------- پاسخ به نظر ----------

type replyInfo struct {
	ID               int64
	Name, Body, Slug string
}

func (a *App) loadReplies(ctx context.Context, ids []int64) []replyInfo {
	rows, err := a.DB.Query(ctx, `SELECT c.id,COALESCE(NULLIF(u.display_name,''),'کاربر '||(1000+(u.id*7919)%9000)::text),c.body,m.slug
FROM comments c JOIN users u ON u.id=c.user_id JOIN media m ON m.id=c.media_id
WHERE c.id=ANY($1) AND c.status='approved' ORDER BY c.id`, ids)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []replyInfo
	for rows.Next() {
		var x replyInfo
		if rows.Scan(&x.ID, &x.Name, &x.Body, &x.Slug) == nil {
			out = append(out, x)
		}
	}
	return out
}

func buildReplyMsg(rs []replyInfo) pushMsg {
	first := rs[0]
	url := fmt.Sprintf("/m/%s?c=%d", first.Slug, first.ID)
	if len(rs) == 1 {
		return pushMsg{Title: faRepl.Replace(first.Name) + " به نظر شما پاسخ داد", Body: clip(first.Body, 100), URL: url, Tag: "reply"}
	}
	return pushMsg{Title: faDigits(len(rs)) + " پاسخ تازه به نظرهای شما", Body: clip(first.Body, 100), URL: url, Tag: "reply"}
}

// deliverReplies با رعایت تنظیمات کاربر، اعلان پاسخ را می‌فرستد؛ در ساعت سکوت تا صبح نگه می‌دارد.
func (a *App) deliverReplies(ctx context.Context, owner int64, ids []int64) {
	p := a.loadPrefs(ctx, owner)
	if !p.Enabled || !p.Replies || p.Devices == 0 || len(ids) == 0 {
		return
	}
	if quietNow(p) {
		key := fmt.Sprintf("push:rpending:%d", owner)
		for _, id := range ids {
			a.RDB.SAdd(ctx, key, id)
		}
		a.RDB.Expire(ctx, key, 48*time.Hour)
		a.RDB.SAdd(ctx, "push:rpending:users", owner)
		return
	}
	if !a.dailyCap(ctx, "rep", owner, 10) {
		return
	}
	if rs := a.loadReplies(ctx, ids); len(rs) > 0 {
		a.sendToUser(ctx, owner, buildReplyMsg(rs))
	}
}

// NotifyReply وقتی پاسخی منتشر شد، به نویسنده نظر اصلی اعلان می‌دهد. notified_at از اعلان تکراری جلوگیری می‌کند
// (مثلاً تأیید دوباره پاسخ توسط مدیر).
func (a *App) NotifyReply(ctx context.Context, cid int64) {
	var parent, replier int64
	if a.DB.QueryRow(ctx, `UPDATE comments SET notified_at=now() WHERE id=$1 AND notified_at IS NULL AND status='approved' AND parent_id IS NOT NULL
RETURNING parent_id,user_id`, cid).Scan(&parent, &replier) != nil {
		return
	}
	var owner int64
	if a.DB.QueryRow(ctx, `SELECT user_id FROM comments WHERE id=$1 AND status='approved'`, parent).Scan(&owner) != nil || owner == replier {
		return
	}
	// صندوق درون‌سایتی همیشه فعال است (حتی بدون اعلان وب)، مگر کاربر «پاسخ به نظرهای من» را خاموش کرده باشد
	if rs := a.loadReplies(ctx, []int64{cid}); len(rs) > 0 {
		if a.loadPrefs(ctx, owner).Replies {
			m := buildReplyMsg(rs)
			a.addNotif(ctx, owner, "reply", m.Title, m.Body, m.URL, fmt.Sprintf("reply:%d", cid))
		}
	}
	a.deliverReplies(ctx, owner, []int64{cid})
}

// flushReplies پاسخ‌های نگه‌داشته‌شده در ساعت سکوت را پس از پایان آن می‌فرستد.
func (a *App) flushReplies(ctx context.Context) {
	uids, _ := a.RDB.SMembers(ctx, "push:rpending:users").Result()
	for _, s := range uids {
		u, err := strconv.ParseInt(s, 10, 64)
		if err != nil {
			a.RDB.SRem(ctx, "push:rpending:users", s)
			continue
		}
		if quietNow(a.loadPrefs(ctx, u)) {
			continue
		}
		key := fmt.Sprintf("push:rpending:%d", u)
		raw, _ := a.RDB.SMembers(ctx, key).Result()
		a.RDB.Del(ctx, key)
		a.RDB.SRem(ctx, "push:rpending:users", s)
		var ids []int64
		for _, x := range raw {
			if id, err := strconv.ParseInt(x, 10, 64); err == nil {
				ids = append(ids, id)
			}
		}
		a.deliverReplies(ctx, u, ids)
	}
}


// ---------- ریلز تازه ----------

// NotifyReel وقتی ریلزی منتشر شد، به دنبال‌کنندگان مداح آن اعلان می‌دهد (صندوق درون‌سایتی و اعلان وب).
// notified_at از اعلان تکراری جلوگیری می‌کند؛ اگر یک مداح چند ریلز پشت‌سرهم بگیرد، اعلان وب هر کاربر
// حداکثر هر ۳۰ دقیقه یک بار برای آن مداح ارسال می‌شود (صندوق درون‌سایتی همه را نگه می‌دارد).
func (a *App) NotifyReel(ctx context.Context, id int64) {
	var mediaID int64
	var slug, caption, cover string
	if a.DB.QueryRow(ctx, `UPDATE reels SET notified_at=now() WHERE id=$1 AND notified_at IS NULL AND status='published'
RETURNING media_id,slug,COALESCE(caption,''),COALESCE(cover_url,'')`, id).Scan(&mediaID, &slug, &caption, &cover) != nil {
		return
	}
	var artistID int64
	var artist, title string
	if a.DB.QueryRow(ctx, `SELECT COALESCE(m.artist_id,0),COALESCE(a.name,''),m.title FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.id=$1`, mediaID).Scan(&artistID, &artist, &title) != nil || artistID == 0 {
		return
	}
	head := "ریلز تازه"
	if artist != "" {
		head += " از " + artist
	}
	body := clip(caption, 100)
	if body == "" {
		body = title
	}
	url := "/reels/" + slug
	a.DB.Exec(ctx, `INSERT INTO notifications(user_id,kind,title,body,url,dedupe_key)
SELECT f.user_id,'reel',$2::text,NULLIF($3::text,''),$4::text,$5::text FROM follows f LEFT JOIN push_prefs p ON p.user_id=f.user_id
WHERE f.target_type='artist' AND f.target_id=$1 AND COALESCE(p.reels,true) ON CONFLICT DO NOTHING`, artistID, head, body, url, fmt.Sprintf("reel:%d", id))
	users := a.userIDs(ctx, `SELECT f.user_id FROM follows f JOIN push_prefs p ON p.user_id=f.user_id
WHERE f.target_type='artist' AND f.target_id=$1 AND p.enabled AND p.reels AND EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id=f.user_id)`, artistID)
	msg := pushMsg{Title: head, Body: body, URL: url, Image: cover, Tag: "reel"}
	a.forEachUser(ctx, users, func(u int64) {
		if quietNow(a.loadPrefs(ctx, u)) {
			return
		}
		if ok, _ := a.RDB.SetNX(ctx, fmt.Sprintf("reel:push:%d:%d", u, artistID), 1, 30*time.Minute).Result(); !ok {
			return
		}
		if !a.dailyCap(ctx, "reel", u, 5) {
			return
		}
		a.sendToUser(ctx, u, msg)
	})
}
