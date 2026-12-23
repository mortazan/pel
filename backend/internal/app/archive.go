package app

// آرشیو سالانه آثار (سال شمسی و قمری) و جدول‌های سمت سرور پنل مدیریت
// (صفحه‌بندی، مرتب‌سازی روی هر ستون، جست‌وجو و خروجی اکسل).

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// Schema24 سال شمسی و قمری هر اثر؛ خالی یعنی «از تاریخ ثبت حساب شود».
const Schema24 = `
ALTER TABLE media ADD COLUMN IF NOT EXISTS year_sh INT;
ALTER TABLE media ADD COLUMN IF NOT EXISTS year_hq INT;
CREATE INDEX IF NOT EXISTS ix_media_year_sh ON media(year_sh) WHERE year_sh IS NOT NULL;
`

// yearShSQL سال شمسی مؤثر اثر: سال ثبت‌شده، وگرنه سال شمسی تاریخ ثبت در سایت (نوروز ≈ ۷۹ روز پس از آغاز سال میلادی)
const yearShSQL = `COALESCE(m.year_sh, (EXTRACT(YEAR FROM (m.created_at AT TIME ZONE 'Asia/Tehran') - interval '79 days')::int - 621))`

func validYear(n int) bool { return n == 0 || (n >= 1250 && n <= 1600) }

// publicMediaFilter شرط‌های مشترک فهرست عمومی آثار و فهرست سال‌ها
func publicMediaFilter(q url.Values, args *[]any) string {
	sql := ""
	add := func(cond string, v any) {
		*args = append(*args, v)
		sql += fmt.Sprintf(" AND "+cond, len(*args))
	}
	if v := q.Get("kind"); v == "video" || v == "audio" {
		add("m.kind=$%d", v)
	}
	if v := q.Get("artist"); v != "" {
		add("EXISTS (SELECT 1 FROM media_artists ma JOIN artists x ON x.id=ma.artist_id WHERE ma.media_id=m.id AND x.slug=$%d)", v)
	}
	if v := q.Get("category"); v != "" {
		add("EXISTS (SELECT 1 FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id AND c.slug=$%d)", v)
	}
	if v := q.Get("hayat"); v != "" {
		add("EXISTS (SELECT 1 FROM media_hayats mh JOIN hayats h ON h.id=mh.hayat_id WHERE mh.media_id=m.id AND h.slug=$%d)", v)
	}
	if v := q.Get("poet"); v != "" {
		add("EXISTS (SELECT 1 FROM media_poets mp JOIN poets p ON p.id=mp.poet_id WHERE mp.media_id=m.id AND p.slug=$%d)", v)
	}
	if q.Get("speech") == "1" {
		sql += " AND EXISTS (SELECT 1 FROM media_artists ma JOIN artists x ON x.id=ma.artist_id WHERE ma.media_id=m.id AND x.role='sokhanran')"
	}
	if v := q.Get("tag"); v != "" {
		add("EXISTS (SELECT 1 FROM media_tags mt JOIN tags t ON t.id=mt.tag_id WHERE mt.media_id=m.id AND t.slug=$%d)", v)
	}
	if n, err := strconv.Atoi(q.Get("year")); err == nil && n > 0 && validYear(n) {
		add(yearShSQL+"=$%d", n)
	}
	return sql
}

// MediaYears سال‌های شمسی که اثر منتشرشده دارند (با همان فیلترهای فهرست آثار)، از جدید به قدیم
func (a *App) MediaYears(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 300*time.Second, func() (any, int) {
		q := r.URL.Query()
		q.Del("year")
		args := []any{}
		cond := publicMediaFilter(q, &args)
		rows, err := a.rowsJSON(r.Context(), `SELECT `+yearShSQL+` AS year, count(*) AS n FROM media m WHERE m.status='published'`+cond+`
GROUP BY 1 ORDER BY 1 DESC LIMIT 200`, args...)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return rows, 200
	})
}

// ---------- جدول‌های پنل مدیریت ----------

type tblCol struct {
	Key, Label, Expr string
	// در خروجی اکسل نیست (مثل نشانی تصویر)
	NoExport bool
	Num      bool
}

type tblDef struct {
	From    string // زیرپرس‌وجو با ستون‌های نهایی
	Search  []string
	Cols    []tblCol
	Default string
	Title   string
	// پردازش ردیف‌ها پس از خواندن (مثلاً ساخت نشانی ویدئو)
	Post func(rows []map[string]any)
}

func (a *App) adminTables(q url.Values, args *[]any) (map[string]tblDef, string) {
	p := func(v any) string { *args = append(*args, v); return "$" + strconv.Itoa(len(*args)) }
	works := func(tbl, col string) string {
		return `(SELECT count(*) FROM ` + tbl + ` x JOIN media mm ON mm.id=x.media_id WHERE x.` + col + `=t0.id)`
	}
	name := q.Get("t")
	defs := map[string]tblDef{}
	switch name {
	case "media":
		w := "true"
		if v := q.Get("status"); mediaStatuses[v] {
			w += " AND m.status=" + p(v)
		}
		if v := q.Get("kind"); v == "audio" || v == "video" {
			w += " AND m.kind=" + p(v)
		}
		if n, err := strconv.Atoi(q.Get("year")); err == nil && n > 0 && validYear(n) {
			w += " AND " + yearShSQL + "=" + p(n)
		}
		defs[name] = tblDef{Title: "آثار", Default: "id", From: `SELECT m.id,m.slug,m.title,m.kind,m.status,m.views,COALESCE(a.name,'') AS artist,m.created_at,
COALESCE(m.duration_sec,0) AS duration_sec,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.year_sh,0) AS year_sh,COALESCE(m.year_hq,0) AS year_hq,
` + yearShSQL + ` AS year,m.rating_count,(SELECT count(*) FROM comments c WHERE c.media_id=m.id) AS comments
FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE ` + w,
			Search: []string{"title", "artist", "slug"},
			Cols: []tblCol{{Key: "cover_url", Label: "کاور", NoExport: true}, {Key: "title", Label: "عنوان"}, {Key: "kind", Label: "نوع"},
				{Key: "artist", Label: "مداح"}, {Key: "status", Label: "وضعیت"}, {Key: "year", Label: "سال شمسی", Num: true},
				{Key: "year_hq", Label: "سال قمری", Num: true}, {Key: "duration_sec", Label: "مدت", Num: true},
				{Key: "views", Label: "بازدید", Num: true}, {Key: "comments", Label: "نظر", Num: true}, {Key: "created_at", Label: "تاریخ ثبت"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "artists":
		role := "madah"
		if q.Get("role") == "sokhanran" {
			role = "sokhanran"
		}
		defs[name] = tblDef{Title: map[string]string{"madah": "مداحان", "sokhanran": "سخنرانان"}[role], Default: "name", From: `SELECT t0.id,t0.slug,t0.name,COALESCE(t0.avatar_url,'') AS avatar_url,t0.role,COALESCE(t0.bio,'') AS bio,
(SELECT count(*) FROM media_artists x WHERE x.artist_id=t0.id) AS works,
(SELECT COALESCE(sum(mm.views),0) FROM media_artists x JOIN media mm ON mm.id=x.media_id WHERE x.artist_id=t0.id)::bigint AS views,
(SELECT count(*) FROM follows f WHERE f.target_type='artist' AND f.target_id=t0.id) AS followers
FROM artists t0 WHERE t0.role=` + p(role),
			Search: []string{"name", "slug"},
			Cols: []tblCol{{Key: "avatar_url", Label: "تصویر", NoExport: true}, {Key: "name", Label: "نام"}, {Key: "slug", Label: "نشانی"},
				{Key: "works", Label: "آثار", Num: true}, {Key: "views", Label: "بازدید آثار", Num: true}, {Key: "followers", Label: "دنبال‌کننده", Num: true}, {Key: "id", Label: "شناسه", Num: true}}}
	case "categories":
		kind := q.Get("kind")
		if kind == "" {
			kind = "topic"
		}
		label := map[string]string{"occasion": "مناسبت‌ها", "style": "سبک‌ها", "speech_topic": "موضوعات سخنرانی"}[kind]
		if label == "" {
			label = "دسته‌ها"
		}
		defs[name] = tblDef{Title: label, Default: "name", From: `SELECT t0.id,t0.slug,t0.name,t0.kind,COALESCE(t0.parent_id,0) AS parent_id,COALESCE(t0.image_url,'') AS image_url,
COALESCE(t0.hijri_month,0) AS hijri_month,COALESCE(t0.hijri_day,0) AS hijri_day,COALESCE(pc.name,'') AS parent,
` + works("media_categories", "category_id") + ` AS works
FROM categories t0 LEFT JOIN categories pc ON pc.id=t0.parent_id WHERE t0.kind=` + p(kind),
			Search: []string{"name", "slug", "parent"},
			Cols: []tblCol{{Key: "image_url", Label: "تصویر", NoExport: true}, {Key: "name", Label: "نام"}, {Key: "slug", Label: "نشانی"},
				{Key: "parent", Label: "گروه مادر"}, {Key: "hijri_month", Label: "ماه قمری", Num: true}, {Key: "hijri_day", Label: "روز", Num: true},
				{Key: "works", Label: "آثار", Num: true}, {Key: "id", Label: "شناسه", Num: true}}}
	case "poets":
		defs[name] = tblDef{Title: "شاعران", Default: "name", From: `SELECT t0.id,t0.slug,t0.name,COALESCE(t0.bio,'') AS bio,COALESCE(t0.avatar_url,'') AS avatar_url,COALESCE(t0.era,'') AS era,
COALESCE(t0.born_year,0) AS born_year,COALESCE(t0.died_year,0) AS died_year,(SELECT count(*) FROM media_poets x WHERE x.poet_id=t0.id) AS works
FROM poets t0`,
			Search: []string{"name", "slug", "era"},
			Cols: []tblCol{{Key: "avatar_url", Label: "تصویر", NoExport: true}, {Key: "name", Label: "نام"}, {Key: "slug", Label: "نشانی"},
				{Key: "era", Label: "دوره"}, {Key: "born_year", Label: "تولد", Num: true}, {Key: "died_year", Label: "وفات", Num: true},
				{Key: "works", Label: "آثار", Num: true}, {Key: "id", Label: "شناسه", Num: true}}}
	case "tags":
		w := "true"
		if v := q.Get("grp"); v != "" {
			w += " AND t0.grp=" + p(v)
		}
		defs[name] = tblDef{Title: "برچسب‌ها", Default: "name", From: `SELECT t0.id,t0.slug,t0.name,t0.grp,array_to_string(COALESCE(t0.aliases,'{}'),'، ') AS aliases,t0.featured,t0.created_at,
COALESCE((SELECT mm.cover_url FROM media_tags x JOIN media mm ON mm.id=x.media_id WHERE x.tag_id=t0.id AND COALESCE(mm.cover_url,'')<>'' ORDER BY mm.views DESC LIMIT 1),'') AS cover_url,
(SELECT count(*) FROM media_tags x WHERE x.tag_id=t0.id) AS works FROM tags t0 WHERE ` + w,
			Search: []string{"name", "slug", "aliases"},
			Cols: []tblCol{{Key: "cover_url", Label: "تصویر", NoExport: true}, {Key: "name", Label: "برچسب"}, {Key: "grp", Label: "گروه"}, {Key: "aliases", Label: "هم‌معنی‌ها"},
				{Key: "featured", Label: "صفحه اصلی"}, {Key: "works", Label: "آثار", Num: true}, {Key: "created_at", Label: "تاریخ ثبت"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "hayats":
		defs[name] = tblDef{Title: "هیئت‌ها", Default: "name", From: `SELECT t0.id,t0.slug,t0.name,COALESCE(t0.city,'') AS city,COALESCE(t0.description,'') AS description,COALESCE(t0.avatar_url,'') AS avatar_url,
COALESCE(t0.cover_url,'') AS cover_url,COALESCE(t0.schedule,'') AS schedule,COALESCE(t0.address,'') AS address,t0.links,t0.created_at,
(SELECT count(*) FROM media_hayats x WHERE x.hayat_id=t0.id) AS works FROM hayats t0`,
			Search: []string{"name", "slug", "city", "schedule"},
			Cols: []tblCol{{Key: "avatar_url", Label: "تصویر", NoExport: true}, {Key: "name", Label: "نام"}, {Key: "city", Label: "شهر"}, {Key: "schedule", Label: "زمان برگزاری"},
				{Key: "works", Label: "آثار", Num: true}, {Key: "created_at", Label: "تاریخ ثبت"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "playlists":
		defs[name] = tblDef{Title: "لیست‌های پخش", Default: "sort_order", From: `SELECT t0.id,t0.title,COALESCE(t0.description,'') AS description,COALESCE(t0.cover_url,'') AS cover_url,COALESCE(t0.cover_style,'') AS cover_style,
(t0.visibility='public') AS published,t0.sort_order,t0.created_at,
COALESCE((SELECT array_agg(c) FROM (SELECT mm.cover_url AS c FROM playlist_items x JOIN media mm ON mm.id=x.media_id WHERE x.playlist_id=t0.id AND mm.status='published' AND COALESCE(mm.cover_url,'')<>'' ORDER BY x.position LIMIT 4) z),'{}') AS covers,
(SELECT count(*) FROM playlist_items x WHERE x.playlist_id=t0.id) AS count,
(SELECT COALESCE(sum(mm.duration_sec),0) FROM playlist_items x JOIN media mm ON mm.id=x.media_id WHERE x.playlist_id=t0.id)::bigint AS duration_sec,
(SELECT COALESCE(sum(mm.views),0) FROM playlist_items x JOIN media mm ON mm.id=x.media_id WHERE x.playlist_id=t0.id)::bigint AS views
FROM playlists t0 WHERE t0.curated`,
			Search: []string{"title", "description"},
			Cols: []tblCol{{Key: "cover_url", Label: "کاور", NoExport: true}, {Key: "title", Label: "عنوان"}, {Key: "published", Label: "وضعیت"}, {Key: "count", Label: "آثار", Num: true},
				{Key: "duration_sec", Label: "مدت", Num: true}, {Key: "views", Label: "بازدید آثار", Num: true}, {Key: "sort_order", Label: "ترتیب", Num: true}, {Key: "created_at", Label: "تاریخ ساخت"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "cats":
		defs[name] = tblDef{Title: "سایر دسته‌ها", Default: "name", From: `SELECT t0.id,t0.slug,t0.name,t0.kind,COALESCE(t0.parent_id,0) AS parent_id,COALESCE(t0.image_url,'') AS image_url,COALESCE(pc.name,'') AS parent,
` + works("media_categories", "category_id") + ` AS works
FROM categories t0 LEFT JOIN categories pc ON pc.id=t0.parent_id WHERE t0.kind NOT IN ('occasion','style','speech_topic')`,
			Search: []string{"name", "slug", "parent"},
			Cols: []tblCol{{Key: "image_url", Label: "تصویر", NoExport: true}, {Key: "name", Label: "نام"}, {Key: "slug", Label: "نشانی"}, {Key: "parent", Label: "گروه مادر"},
				{Key: "works", Label: "آثار", Num: true}, {Key: "id", Label: "شناسه", Num: true}}}
	case "events":
		w := "true"
		if q.Get("past") != "1" {
			w = "t0.event_date >= current_date - 30"
		}
		defs[name] = tblDef{Title: "تقویم مناسبتی", Default: "event_date", From: `SELECT t0.id,t0.title,COALESCE(t0.occasion,'') AS occasion,t0.event_date,COALESCE(t0.hijri_label,'') AS hijri_label,
COALESCE(t0.shamsi_label,'') AS shamsi_label,COALESCE(t0.description,'') AS description,COALESCE(t0.category_slug,'') AS category_slug,COALESCE(c.name,'') AS category,COALESCE(c.image_url,'') AS image_url
FROM events t0 LEFT JOIN categories c ON c.slug=t0.category_slug WHERE ` + w,
			Search: []string{"title", "occasion", "description", "category"},
			Cols: []tblCol{{Key: "image_url", Label: "تصویر", NoExport: true}, {Key: "title", Label: "عنوان"}, {Key: "occasion", Label: "نوع"}, {Key: "event_date", Label: "تاریخ"},
				{Key: "shamsi_label", Label: "شمسی"}, {Key: "hijri_label", Label: "قمری"}, {Key: "category", Label: "دسته مرتبط"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "users":
		w := "true"
		if v := q.Get("role"); v == "admin" || v == "user" {
			w += " AND t0.role=" + p(v)
		}
		defs[name] = tblDef{Title: "کاربران", Default: "id", From: `SELECT t0.id,t0.email,COALESCE(t0.phone,'') AS phone,COALESCE(t0.display_name,'') AS display_name,t0.role,t0.created_at,
COALESCE(t0.comment_ban_until > now(), false) AS banned,
(SELECT count(*) FROM comments c WHERE c.user_id=t0.id) AS comments,
(SELECT count(*) FROM follows f WHERE f.user_id=t0.id) AS follows
FROM users t0 WHERE ` + w,
			Search: []string{"email", "phone", "display_name"},
			Cols: []tblCol{{Key: "display_name", Label: "نام"}, {Key: "email", Label: "ایمیل"}, {Key: "phone", Label: "موبایل"}, {Key: "role", Label: "نقش"},
				{Key: "comments", Label: "نظر", Num: true}, {Key: "follows", Label: "دنبال‌شده", Num: true}, {Key: "created_at", Label: "عضویت"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "comments":
		st := q.Get("status")
		if st != "approved" && st != "rejected" && st != "all" {
			st = "pending"
		}
		w := "true"
		if st != "all" {
			w = "c.status=" + p(st)
		}
		defs[name] = tblDef{Title: "نظرات", Default: "id", From: `SELECT c.id,c.parent_id,c.body,c.status,c.pinned,c.created_at,c.edited_at,COALESCE(c.flag,'') AS flag,c.user_id,
m.slug AS media_slug,m.title AS media_title,COALESCE(m.cover_url,'') AS cover_url,u.email,COALESCE(u.display_name,'') AS display_name,COALESCE(u.comment_ban_until > now(), false) AS banned,
(SELECT count(*) FROM reports rp WHERE rp.target_type='comment' AND rp.target_id=c.id) AS reports
FROM comments c JOIN media m ON m.id=c.media_id JOIN users u ON u.id=c.user_id WHERE ` + w,
			Search: []string{"body", "email", "media_title", "display_name"},
			Cols: []tblCol{{Key: "cover_url", Label: "اثر", NoExport: true}, {Key: "body", Label: "متن نظر"}, {Key: "email", Label: "کاربر"}, {Key: "media_title", Label: "روی اثر"},
				{Key: "status", Label: "وضعیت"}, {Key: "reports", Label: "گزارش", Num: true}, {Key: "created_at", Label: "تاریخ"}, {Key: "id", Label: "شناسه", Num: true}}}
	case "reels":
		w := "true"
		if v := q.Get("status"); v == "published" || v == "draft" {
			w += " AND t0.status=" + p(v)
		}
		defs[name] = tblDef{Title: "ریلزها", Default: "id", From: `SELECT t0.id,t0.slug,t0.status,COALESCE(t0.caption,'') AS caption,t0.path,COALESCE(t0.path_sd,'') AS path_sd,
COALESCE(NULLIF(t0.cover_url,''),m.cover_url,'') AS cover_url,COALESCE(t0.duration_sec,0)::int AS duration_sec,t0.views,m.title AS media_title,m.slug AS media_slug,
COALESCE(a.name,'') AS artist,t0.created_at,t0.published_at,(SELECT count(*) FROM likes l WHERE l.target_type='reel' AND l.target_id=t0.id) AS likes
FROM reels t0 JOIN media m ON m.id=t0.media_id LEFT JOIN artists a ON a.id=m.artist_id WHERE ` + w,
			Search: []string{"caption", "media_title", "artist", "slug"},
			Cols: []tblCol{{Key: "cover_url", Label: "کاور", NoExport: true}, {Key: "media_title", Label: "اثر"}, {Key: "artist", Label: "مداح"}, {Key: "caption", Label: "کپشن"},
				{Key: "status", Label: "وضعیت"}, {Key: "duration_sec", Label: "مدت", Num: true}, {Key: "views", Label: "بازدید", Num: true}, {Key: "likes", Label: "پسند", Num: true},
				{Key: "created_at", Label: "تاریخ ساخت"}, {Key: "id", Label: "شناسه", Num: true}},
			Post: a.reelURLs}
	}
	return defs, name
}

// AdminTable GET /admin/table?t=media|artists|categories|poets&page=&size=&sort=&dir=&q=&format=json|xlsx
func (a *App) AdminTable(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	args := []any{}
	defs, name := a.adminTables(q, &args)
	d, ok := defs[name]
	if !ok {
		httpErr(w, 404, "جدول نامعتبر")
		return
	}
	where := "true"
	if s := strings.TrimSpace(q.Get("q")); s != "" {
		args = append(args, "%"+s+"%")
		ors := []string{}
		for _, c := range d.Search {
			ors = append(ors, fmt.Sprintf("t.%s ILIKE $%d", c, len(args)))
		}
		where = "(" + strings.Join(ors, " OR ") + ")"
	}
	sort := q.Get("sort")
	valid := sort == "id"
	for _, c := range d.Cols {
		if c.Key == sort {
			valid = true
		}
	}
	if !valid {
		sort = d.Default
	}
	dir := "ASC"
	if q.Get("dir") == "desc" || (q.Get("dir") == "" && sort == "id") {
		dir = "DESC"
	}
	order := fmt.Sprintf(" ORDER BY t.%s %s NULLS LAST, t.id DESC", sort, dir)
	base := "FROM (" + d.From + ") t WHERE " + where
	var total int
	if err := a.DB.QueryRow(r.Context(), "SELECT count(*) "+base, args...).Scan(&total); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	if q.Get("format") == "xlsx" {
		rows, err := a.rowsJSON(r.Context(), "SELECT * "+base+order+" LIMIT 20000", args...)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
		if d.Post != nil {
			d.Post(rows)
		}
		cols := []tblCol{}
		for _, c := range d.Cols {
			if !c.NoExport {
				cols = append(cols, c)
			}
		}
		b, err := buildXLSX(d.Title, cols, rows)
		if err != nil {
			httpErr(w, 500, "ساخت فایل ناموفق بود")
			return
		}
		fn := fmt.Sprintf("%s-%s.xlsx", name, time.Now().Format("20060102-1504"))
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		w.Header().Set("Content-Disposition", `attachment; filename="`+fn+`"`)
		w.Header().Set("Cache-Control", "no-store")
		w.Write(b)
		return
	}
	size, _ := strconv.Atoi(q.Get("size"))
	if q.Get("size") == "all" {
		size = 5000
	}
	if size <= 0 {
		size = 25
	}
	size = min(size, 5000)
	page, _ := strconv.Atoi(q.Get("page"))
	page = max(page, 1)
	rows, err := a.rowsJSON(r.Context(), "SELECT * "+base+order+fmt.Sprintf(" LIMIT %d OFFSET %d", size, (page-1)*size), args...)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	if d.Post != nil {
		d.Post(rows)
	}
	cols := []map[string]any{}
	for _, c := range d.Cols {
		cols = append(cols, map[string]any{"key": c.Key, "label": c.Label, "num": c.Num, "export": !c.NoExport})
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"rows": rows, "total": total, "page": page, "size": size, "sort": sort, "dir": strings.ToLower(dir), "cols": cols, "title": d.Title})
}

// MediaYear PUT /admin/media/{id}/year {year_sh, year_hq} — صفر یعنی خالی
func (a *App) MediaYear(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Sh int `json:"year_sh"`
		Hq int `json:"year_hq"`
	}
	if !decode(r, &in) || !validYear(in.Sh) || !validYear(in.Hq) {
		httpErr(w, 400, "سال نامعتبر است")
		return
	}
	id, _ := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if _, err := a.DB.Exec(r.Context(), `UPDATE media SET year_sh=NULLIF($2,0), year_hq=NULLIF($3,0) WHERE id=$1`, id, in.Sh, in.Hq); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ---------- خروجی XLSX (بدون وابستگی بیرونی) ----------

func xmlEsc(s string) string {
	var b bytes.Buffer
	xml.EscapeText(&b, []byte(s))
	return b.String()
}

func colName(i int) string {
	s := ""
	for i++; i > 0; i = (i - 1) / 26 {
		s = string(rune('A'+(i-1)%26)) + s
	}
	return s
}

var zeroBlank = map[string]bool{"year_hq": true, "hijri_month": true, "hijri_day": true, "born_year": true, "died_year": true}

var kindFA = map[string]string{"audio": "صوت", "video": "ویدئو"}
var statusFA = map[string]string{"uploaded": "بارگذاری‌شده", "processing": "در حال پردازش", "draft": "پیش‌نویس", "published": "منتشرشده", "failed": "ناموفق",
	"pending": "در انتظار بررسی", "approved": "تأییدشده", "rejected": "ردشده"}
var grpFA = map[string]string{"topic": "موضوع", "occasion": "مناسبت", "person": "شخصیت", "mood": "حال‌وهوا", "style": "سبک", "place": "مکان"}
var roleFA = map[string]string{"admin": "مدیر", "user": "کاربر"}

func cellText(key string, v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case time.Time:
		if key == "event_date" {
			return x.Format("2006-01-02")
		}
		return x.In(tehran).Format("2006-01-02 15:04")
	case bool:
		if key == "published" {
			return map[bool]string{true: "منتشرشده", false: "پیش‌نویس"}[x]
		}
		return map[bool]string{true: "بله", false: "خیر"}[x]
	case string:
		if key == "grp" && grpFA[x] != "" {
			return grpFA[x]
		}
		if key == "role" && roleFA[x] != "" {
			return roleFA[x]
		}
		if key == "kind" && kindFA[x] != "" {
			return kindFA[x]
		}
		if key == "status" && statusFA[x] != "" {
			return statusFA[x]
		}
		return x
	}
	return fmt.Sprint(v)
}

func buildXLSX(title string, cols []tblCol, rows []map[string]any) ([]byte, error) {
	var sheet strings.Builder
	sheet.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`)
	sheet.WriteString(`<sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`)
	for i, c := range cols {
		wd := 14
		if !c.Num {
			wd = 30
		}
		fmt.Fprintf(&sheet, `<col min="%d" max="%d" width="%d" customWidth="1"/>`, i+1, i+1, wd)
	}
	sheet.WriteString(`</cols><sheetData><row r="1">`)
	for i, c := range cols {
		fmt.Fprintf(&sheet, `<c r="%s1" t="inlineStr" s="1"><is><t>%s</t></is></c>`, colName(i), xmlEsc(c.Label))
	}
	sheet.WriteString(`</row>`)
	for ri, row := range rows {
		fmt.Fprintf(&sheet, `<row r="%d">`, ri+2)
		for i, c := range cols {
			ref := fmt.Sprintf("%s%d", colName(i), ri+2)
			v := row[c.Key]
			if c.Num {
				if zeroBlank[c.Key] && fmt.Sprint(v) == "0" {
					fmt.Fprintf(&sheet, `<c r="%s"/>`, ref)
					continue
				}
				if n, err := strconv.ParseFloat(fmt.Sprint(v), 64); err == nil && v != nil {
					fmt.Fprintf(&sheet, `<c r="%s"><v>%s</v></c>`, ref, strconv.FormatFloat(n, 'f', -1, 64))
					continue
				}
			}
			fmt.Fprintf(&sheet, `<c r="%s" t="inlineStr"><is><t>%s</t></is></c>`, ref, xmlEsc(cellText(c.Key, v)))
		}
		sheet.WriteString(`</row>`)
	}
	sheet.WriteString(`</sheetData></worksheet>`)

	files := map[string]string{
		"[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
		"_rels/.rels":                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/workbook.xml":            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="` + xmlEsc(sheetName(title)) + `" sheetId="1" r:id="rId1"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
		"xl/styles.xml":              `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Tahoma"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF8A6A2E"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`,
		"xl/worksheets/sheet1.xml":   sheet.String(),
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, n := range []string{"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"} {
		f, err := zw.Create(n)
		if err != nil {
			return nil, err
		}
		if _, err := f.Write([]byte(files[n])); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// نام برگه در اکسل حداکثر ۳۱ نویسه و بدون نویسه‌های ممنوع است
func sheetName(s string) string {
	s = strings.Map(func(r rune) rune {
		if strings.ContainsRune(`[]:*?/\`, r) {
			return -1
		}
		return r
	}, s)
	if rs := []rune(s); len(rs) > 31 {
		s = string(rs[:31])
	}
	if s == "" {
		s = "Sheet1"
	}
	return s
}
