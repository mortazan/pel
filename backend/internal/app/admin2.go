package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func (a *App) snapshot(r *http.Request, id int64, why string) {
	a.DB.Exec(r.Context(), `INSERT INTO media_versions(media_id,snapshot)
SELECT id, jsonb_build_object('why',$2::text,'title',title,'description',description,'source_path',source_path,'hls_path',hls_path,'cover_url',cover_url,'duration_sec',duration_sec)
FROM media WHERE id=$1`, id, why)
}

func (a *App) SetLyrics(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Poet        string  `json:"poet"`
		Plain       string  `json:"plain"`
		LRC         string  `json:"lrc"`
		Translation *string `json:"translation"`
		Reviewed    bool    `json:"reviewed"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO lyrics(media_id,poet,plain,lrc,translation,needs_review,manual,updated_at) VALUES($1,$2,$3,$4,$5,$6,true,now())
ON CONFLICT (media_id) DO UPDATE SET poet=EXCLUDED.poet,plain=EXCLUDED.plain,lrc=EXCLUDED.lrc,translation=COALESCE($7,lyrics.translation),needs_review=EXCLUDED.needs_review,manual=true,updated_at=now()`,
		pid(r, "id"), in.Poet, in.Plain, in.LRC, in.Translation, !in.Reviewed, in.Translation)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.linkPoet(r.Context(), pid(r, "id"), in.Poet)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) SetCredits(w http.ResponseWriter, r *http.Request) {
	var in []struct {
		Role string `json:"role"`
		Name string `json:"name"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	id := pid(r, "id")
	a.DB.Exec(r.Context(), `DELETE FROM media_credits WHERE media_id=$1`, id)
	for i, c := range in {
		a.DB.Exec(r.Context(), `INSERT INTO media_credits(media_id,role,name,position) VALUES($1,$2,$3,$4)`, id, c.Role, c.Name, i)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AddCover(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind string `json:"kind"`
		URL  string `json:"url"`
	}
	if !decode(r, &in) || in.URL == "" || in.Kind == "" {
		httpErr(w, 400, "kind و url لازم است")
		return
	}
	id := pid(r, "id")
	a.DB.Exec(r.Context(), `UPDATE media_covers SET active=false WHERE media_id=$1 AND kind=$2`, id, in.Kind)
	a.DB.Exec(r.Context(), `INSERT INTO media_covers(media_id,kind,url) VALUES($1,$2,$3)`, id, in.Kind, in.URL)
	if in.Kind == "video" || in.Kind == "audio" || in.Kind == "main" {
		a.DB.Exec(r.Context(), `UPDATE media SET cover_url=$2 WHERE id=$1`, id, in.URL)
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) RestoreCover(w http.ResponseWriter, r *http.Request) {
	var url string
	if a.DB.QueryRow(r.Context(), `SELECT url FROM media_covers WHERE id=$1 AND media_id=$2`, pid(r, "cid"), pid(r, "id")).Scan(&url) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE media SET cover_url=$2 WHERE id=$1`, pid(r, "id"), url)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// UpdateMedia ویرایش اطلاعات با ذخیره نسخه قبلی؛ slug و آمار حفظ می‌شود.
func (a *App) UpdateMedia(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Title         string   `json:"title"`
		Description   string   `json:"description"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	id := pid(r, "id")
	a.snapshot(r, id, "metadata")
	a.DB.Exec(r.Context(), `UPDATE media SET title=COALESCE(NULLIF($2,''),title), description=$3 WHERE id=$1`, id, in.Title, in.Description)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ReplaceFile فایل اصلاح‌شده را جایگزین می‌کند، بدون تغییر آدرس صفحه، آمار، لایک‌ها و پلی‌لیست‌ها.
func (a *App) ReplaceFile(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var slug string
	if a.DB.QueryRow(r.Context(), `SELECT slug FROM media WHERE id=$1`, id).Scan(&slug) != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	mr, err := r.MultipartReader()
	if err != nil {
		httpErr(w, 400, "درخواست multipart لازم است")
		return
	}
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			httpErr(w, 400, "خطا در خواندن فرم")
			return
		}
		if part.FileName() == "" {
			continue
		}
		ext := strings.ToLower(filepath.Ext(part.FileName()))
		if !allowedExt[ext] {
			httpErr(w, 400, "فرمت پشتیبانی نمی‌شود")
			return
		}
		dst := filepath.Join(a.Cfg.MediaRoot, "src", slug+"-v"+strconv.FormatInt(time.Now().Unix(), 10)+ext)
		f, err := os.Create(dst)
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		_, err = io.Copy(f, part)
		f.Close()
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		a.snapshot(r, id, "file_replaced")
		a.DB.Exec(r.Context(), `UPDATE media SET source_path=$2,status='uploaded' WHERE id=$1`, id, dst)
		a.RDB.LPush(r.Context(), "queue:media", strconv.FormatInt(id, 10))
		writeJSON(w, 200, map[string]any{"id": id, "status": "uploaded"})
		return
	}
	httpErr(w, 400, "فایل ارسال نشده")
}

func (a *App) MediaVersions(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,snapshot,created_at FROM media_versions WHERE media_id=$1 ORDER BY id DESC`, pid(r, "id"))
}

func (a *App) CreateSmart(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Slug     string          `json:"slug"`
		Title    string          `json:"title"`
		Sort     string          `json:"sort"`
		Rules    json.RawMessage `json:"rules"`
		Pinned   []int64         `json:"pinned"`
		Excluded []int64         `json:"excluded"`
	}
	if !decode(r, &in) || in.Slug == "" || in.Title == "" {
		httpErr(w, 400, "slug و title لازم است")
		return
	}
	if len(in.Rules) == 0 {
		in.Rules = json.RawMessage(`{}`)
	}
	if in.Sort == "" {
		in.Sort = "new"
	}
	if in.Pinned == nil {
		in.Pinned = []int64{}
	}
	if in.Excluded == nil {
		in.Excluded = []int64{}
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO smart_playlists(slug,title,rules,pinned,excluded,sort) VALUES($1,$2,$3::jsonb,$4,$5,$6)
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title,rules=EXCLUDED.rules,pinned=EXCLUDED.pinned,excluded=EXCLUDED.excluded,sort=EXCLUDED.sort`,
		in.Slug, in.Title, string(in.Rules), in.Pinned, in.Excluded, in.Sort)
	if err != nil {
		httpErr(w, 400, "قوانین نامعتبر است")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) CreateChannel(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Slug      string `json:"slug"`
		Name      string `json:"name"`
		Kind      string `json:"kind"`
		SmartSlug string `json:"smart_slug"`
	}
	if !decode(r, &in) || in.Slug == "" || in.Name == "" {
		httpErr(w, 400, "slug و name لازم است")
		return
	}
	if in.Kind != "radio" {
		in.Kind = "live"
	}
	playID, key := randHex(8), randHex(16)
	_, err := a.DB.Exec(r.Context(), `INSERT INTO channels(slug,name,kind,play_id,stream_key,smart_slug) VALUES($1,$2,$3,$4,$5,NULLIF($6,''))`,
		in.Slug, in.Name, in.Kind, playID, key, in.SmartSlug)
	if err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	writeJSON(w, 200, map[string]string{"rtmp_url": "rtmp://<server>/live/" + playID + "?secret=" + key, "play_id": playID})
}

func (a *App) UpdateChannel(w http.ResponseWriter, r *http.Request) {
	var in struct {
		TitleNow     string     `json:"title_now"`
		NextTitle    string     `json:"next_title"`
		Announcement string     `json:"announcement"`
		NextAt       *time.Time `json:"next_at"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE channels SET title_now=COALESCE(NULLIF($2,''),title_now),next_title=COALESCE(NULLIF($3,''),next_title),
announcement=COALESCE(NULLIF($4,''),announcement),next_at=COALESCE($5,next_at) WHERE slug=$1`, chiParam(r, "slug"), in.TitleNow, in.NextTitle, in.Announcement, in.NextAt)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) CreateEvent(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Title        string `json:"title"`
		Occasion     string `json:"occasion"`
		Date         string `json:"date"`
		HijriLabel   string `json:"hijri_label"`
		ShamsiLabel  string `json:"shamsi_label"`
		Description  string `json:"description"`
		CategorySlug string `json:"category_slug"`
	}
	if !decode(r, &in) || in.Title == "" || in.Date == "" {
		httpErr(w, 400, "title و date (YYYY-MM-DD) لازم است")
		return
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO events(title,occasion,event_date,hijri_label,shamsi_label,description,category_slug) VALUES($1,$2,$3::date,$4,$5,$6,$7)`,
		in.Title, in.Occasion, in.Date, in.HijriLabel, in.ShamsiLabel, in.Description, in.CategorySlug)
	if err != nil {
		httpErr(w, 400, "تاریخ نامعتبر")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) CreateImage(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Slug         string   `json:"slug"`
		Title        string   `json:"title"`
		URL          string   `json:"url"`
		ThumbURL     string   `json:"thumb_url"`
		Photographer string   `json:"photographer"`
		Place        string   `json:"place"`
		License      string   `json:"license"`
		Width        int      `json:"width"`
		Height       int      `json:"height"`
		Tags         []string `json:"tags"`
		MediaID      *int64   `json:"media_id"`
	}
	if !decode(r, &in) || in.Slug == "" || in.URL == "" {
		httpErr(w, 400, "slug و url لازم است")
		return
	}
	ori := "square"
	if in.Width > in.Height {
		ori = "landscape"
	} else if in.Width < in.Height {
		ori = "portrait"
	}
	if in.Tags == nil {
		in.Tags = []string{}
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO images(slug,title,url,thumb_url,width,height,orientation,photographer,place,license,media_id,tags)
VALUES($1,$2,$3,NULLIF($4,''),$5,$6,$7,$8,$9,$10,$11,$12)`, in.Slug, in.Title, in.URL, in.ThumbURL, in.Width, in.Height, ori, in.Photographer, in.Place, in.License, in.MediaID, in.Tags)
	if err != nil {
		httpErr(w, 409, "slug تکراری است")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) CreateProduct(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Slug       string          `json:"slug"`
		Title      string          `json:"title"`
		Kind       string          `json:"kind"`
		PreviewURL string          `json:"preview_url"`
		FilePath   string          `json:"file_path"`
		Price      int64           `json:"price"`
		Meta       json.RawMessage `json:"meta"`
	}
	if !decode(r, &in) || in.Slug == "" || in.Title == "" {
		httpErr(w, 400, "slug و title لازم است")
		return
	}
	if len(in.Meta) == 0 {
		in.Meta = json.RawMessage(`{}`)
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO products(slug,title,kind,price,preview_url,file_path,meta) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
		in.Slug, in.Title, in.Kind, in.Price, in.PreviewURL, in.FilePath, string(in.Meta))
	if err != nil {
		httpErr(w, 409, "slug تکراری یا meta نامعتبر")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

var platforms = map[string]bool{"telegram": true, "instagram": true, "youtube": true, "aparat": true, "eitaa": true, "bale": true, "rubika": true, "whatsapp": true}

func (a *App) CreatePublishJobs(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaID     int64      `json:"media_id"`
		Platforms   []string   `json:"platforms"`
		Caption     string     `json:"caption"`
		ScheduledAt *time.Time `json:"scheduled_at"`
	}
	if !decode(r, &in) || in.MediaID == 0 || len(in.Platforms) == 0 {
		httpErr(w, 400, "media_id و platforms لازم است")
		return
	}
	created := 0
	for _, p := range in.Platforms {
		if !platforms[p] {
			continue
		}
		tag, _ := a.DB.Exec(r.Context(), `INSERT INTO publish_jobs(media_id,platform,caption,scheduled_at) VALUES($1,$2,$3,COALESCE($4,now())) ON CONFLICT DO NOTHING`,
			in.MediaID, p, in.Caption, in.ScheduledAt)
		created += int(tag.RowsAffected())
	}
	writeJSON(w, 200, map[string]int{"created": created})
}

func (a *App) ListPublishJobs(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,media_id,platform,status,scheduled_at,result_url,error,attempts FROM publish_jobs ORDER BY id DESC LIMIT 200`)
}

func (a *App) RetryPublishJob(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `UPDATE publish_jobs SET status='retry',attempts=0,error=NULL WHERE id=$1 AND status IN ('failed','manual')`, pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) ModerateComment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Status string `json:"status"`
		Pinned *bool  `json:"pinned"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	var oldStatus, cbody, slug string
	var author int64
	a.DB.QueryRow(r.Context(), `SELECT c.status,c.body,c.user_id,m.slug FROM comments c JOIN media m ON m.id=c.media_id WHERE c.id=$1`, pid(r, "id")).Scan(&oldStatus, &cbody, &author, &slug)
	a.DB.Exec(r.Context(), `UPDATE comments SET status=COALESCE(NULLIF($2,''),status),pinned=COALESCE($3,pinned) WHERE id=$1`, pid(r, "id"), in.Status, in.Pinned)
	// نتیجه بررسی نظر را به نویسنده اطلاع بده
	if oldStatus == "pending" && author != 0 {
		switch in.Status {
		case "approved":
			a.addNotif(r.Context(), author, "comment", "نظر شما تأیید شد", clip(cbody, 80), fmt.Sprintf("/m/%s?c=%d", slug, pid(r, "id")), fmt.Sprintf("cmt:%d:approved", pid(r, "id")))
		case "rejected":
			a.addNotif(r.Context(), author, "comment", "نظر شما منتشر نشد", "این نظر با قوانین نظردهی (احترام، بدون لینک و تبلیغ) سازگار نبود.", "/m/"+slug, fmt.Sprintf("cmt:%d:rejected", pid(r, "id")))
		}
	}
	if in.Status == "approved" {
		a.RDB.RPush(r.Context(), "queue:notify:reply", pid(r, "id"))
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminOrders(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT o.id,o.type,o.status,o.price,o.details,o.created_at,u.email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 200`)
}

func (a *App) UpdateOrder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Status string `json:"status"`
		Price  *int64 `json:"price"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	var u int64
	a.DB.QueryRow(r.Context(), `UPDATE orders SET status=COALESCE(NULLIF($2,''),status),price=COALESCE($3,price) WHERE id=$1 RETURNING user_id`, pid(r, "id"), in.Status, in.Price).Scan(&u)
	if u != 0 {
		a.notify(r.Context(), u, "order_updated", map[string]any{"order_id": pid(r, "id"), "status": in.Status})
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminStats(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT
(SELECT count(*) FROM media WHERE status='published') AS published,
(SELECT count(*) FROM media WHERE status='draft') AS drafts,
(SELECT count(*) FROM media WHERE status='failed') AS failed,
(SELECT count(*) FROM users) AS users,
(SELECT count(*) FROM comments WHERE status='pending') AS pending_comments,
(SELECT count(*) FROM lyrics WHERE needs_review) AS lyrics_need_review,
(SELECT count(*) FROM publish_jobs WHERE status IN ('pending','retry')) AS publish_pending,
(SELECT count(*) FROM orders WHERE status='submitted') AS new_orders`)
	if err != nil || len(rows) == 0 {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, rows[0])
}
