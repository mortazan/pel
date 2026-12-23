package app

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// برگه‌های فهرست (مداحان، سخنرانان، شاعران، مناسبت‌ها، سبک‌ها، هیئت‌ها) با همان آدرس‌های سایت قبلی.
// هر برگه خودکار از داده‌های سایت پر می‌شود؛ چینش، عکس، عنوان، لینک و پنهان‌کردن که مدیر ذخیره کند
// رویش می‌نشیند و موردهای تازه‌ای که هنوز چیده نشده‌اند خودکار به انتها اضافه می‌شوند.

var listPages = map[string]string{
	"madahan": "مداحان", "sokhanranan": "سخنرانان", "poets": "شاعران",
	"events": "مناسبت‌ها", "styles": "سبک‌ها", "heyat-ha": "هیئت‌ها",
}

type PageItem struct {
	Ref      string      `json:"ref,omitempty"` // شناسه پایدار منبع (مثلا artist:12)؛ برای مورد دلخواه خالی است
	Title    string      `json:"title"`
	Image    string      `json:"image_url"`
	Href     string      `json:"href"`
	Sub      string      `json:"sub,omitempty"`
	Works    int64       `json:"works,omitempty"`
	Hidden   bool        `json:"hidden,omitempty"`
	Children []*PageItem `json:"children,omitempty"`
}

func (a *App) pageRows(ctx context.Context, sql string, args ...any) ([]*PageItem, error) {
	rows, err := a.DB.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*PageItem{}
	for rows.Next() {
		it := &PageItem{}
		if err := rows.Scan(&it.Ref, &it.Title, &it.Image, &it.Href, &it.Sub, &it.Works); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// categoryTree دسته‌های یک نوع را درختی (دسته مادر و زیرمجموعه) برمی‌گرداند.
func (a *App) categoryTree(ctx context.Context, kind string) ([]*PageItem, error) {
	rows, err := a.DB.Query(ctx, `SELECT c.id,COALESCE(c.parent_id,0),c.name,c.slug,c.image_url,
(SELECT count(*) FROM media_categories mc JOIN media m ON m.id=mc.media_id WHERE mc.category_id=c.id AND m.status='published')
FROM categories c WHERE c.kind=$1 ORDER BY c.id`, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type node struct {
		id, parent int64
		it         *PageItem
	}
	list := []node{}
	byID := map[int64]*PageItem{}
	for rows.Next() {
		n := node{it: &PageItem{}}
		var slug string
		if err := rows.Scan(&n.id, &n.parent, &n.it.Title, &slug, &n.it.Image, &n.it.Works); err != nil {
			return nil, err
		}
		n.it.Href = categoryBase[kind] + slug
		n.it.Ref = "category:" + strconv.FormatInt(n.id, 10)
		byID[n.id] = n.it
		list = append(list, n)
	}
	roots := []*PageItem{}
	for _, n := range list {
		if p, ok := byID[n.parent]; ok && n.parent != n.id {
			p.Children = append(p.Children, n.it)
		} else {
			roots = append(roots, n.it)
		}
	}
	return roots, rows.Err()
}

// پیشوند آدرس دسته‌ها همان آدرس برگه‌های سایت قبلی است
var categoryBase = map[string]string{"style": "/styles/", "occasion": "/events/"}

func (a *App) autoPage(ctx context.Context, page string) ([]*PageItem, error) {
	artists := `SELECT 'artist:'||ar.id,ar.name,COALESCE(ar.avatar_url,''),CASE WHEN ar.role='sokhanran' THEN '/sokhanranan/' ELSE '/madahan/' END||ar.slug,'',
(SELECT count(*) FROM media m JOIN media_artists ma ON ma.media_id=m.id WHERE ma.artist_id=ar.id AND m.status='published') FROM artists ar WHERE ar.role=$1 ORDER BY ar.name`
	switch page {
	case "madahan":
		return a.pageRows(ctx, artists, "madah")
	case "sokhanranan":
		return a.pageRows(ctx, artists, "sokhanran")
	case "poets":
		return a.pageRows(ctx, `SELECT 'poet:'||p.id,p.name,COALESCE(p.avatar_url,''),'/poets/'||p.slug,COALESCE(p.era,''),
(SELECT count(*) FROM media m JOIN media_poets x ON x.media_id=m.id WHERE x.poet_id=p.id AND m.status='published') FROM poets p ORDER BY p.name`)
	case "heyat-ha":
		return a.pageRows(ctx, `SELECT 'hayat:'||h.id,h.name,COALESCE(h.avatar_url,''),'/heyat-ha/'||h.slug,COALESCE(h.city,''),
(SELECT count(*) FROM media m JOIN media_hayats x ON x.media_id=m.id WHERE x.hayat_id=h.id AND m.status='published') FROM hayats h ORDER BY h.name`)
	case "styles":
		return a.categoryTree(ctx, "style")
	case "events":
		return a.categoryTree(ctx, "occasion")
	}
	return []*PageItem{}, nil
}

func (a *App) savedPage(ctx context.Context, page string) ([]*PageItem, error) {
	rows, err := a.DB.Query(ctx, `SELECT id,COALESCE(parent_id,0),ref,title,image_url,href,hidden FROM page_items WHERE page=$1 ORDER BY position,id`, page)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	roots := []*PageItem{}
	byID := map[int64]*PageItem{}
	kids := []struct {
		parent int64
		it     *PageItem
	}{}
	for rows.Next() {
		var id, parent int64
		it := &PageItem{}
		if err := rows.Scan(&id, &parent, &it.Ref, &it.Title, &it.Image, &it.Href, &it.Hidden); err != nil {
			return nil, err
		}
		byID[id] = it
		if parent == 0 {
			roots = append(roots, it)
		} else {
			kids = append(kids, struct {
				parent int64
				it     *PageItem
			}{parent, it})
		}
	}
	for _, k := range kids {
		if p := byID[k.parent]; p != nil {
			p.Children = append(p.Children, k.it)
		}
	}
	return roots, rows.Err()
}

func indexByRef(l []*PageItem, m map[string]*PageItem) map[string]*PageItem {
	for _, it := range l {
		if it.Ref != "" {
			m[it.Ref] = it
		}
		indexByRef(it.Children, m)
	}
	return m
}

// mergePage چینش ذخیره‌شده را روی داده خودکار می‌نشاند (جفت‌کردن با Ref).
// فیلد خالی در چینش یعنی «از منبع بخوان»؛ موردی که منبعش حذف شده کنار می‌رود و موردهای تازه به انتهای همان سطح اضافه می‌شوند.
func mergePage(saved, auto []*PageItem) []*PageItem {
	index := indexByRef(auto, map[string]*PageItem{})
	used := indexByRef(saved, map[string]*PageItem{})
	var fill func([]*PageItem, []*PageItem) []*PageItem
	fill = func(s, fresh []*PageItem) []*PageItem {
		out := []*PageItem{}
		for _, it := range s {
			var sub []*PageItem
			if it.Ref != "" {
				x := index[it.Ref]
				if x == nil {
					// منبع حذف شده: فقط اگر مدیر خودش عنوان و لینک داده باشد می‌ماند
					if it.Title == "" || it.Href == "" {
						continue
					}
					it.Ref = ""
				} else {
					it.Sub, it.Works, sub = x.Sub, x.Works, x.Children
					it.Title, it.Image, it.Href = or(it.Title, x.Title), or(it.Image, x.Image), or(it.Href, x.Href)
				}
			}
			it.Children = fill(it.Children, sub)
			out = append(out, it)
		}
		for _, it := range fresh {
			if used[it.Ref] == nil {
				used[it.Ref] = it
				it.Children = fill(nil, it.Children)
				out = append(out, it)
			}
		}
		return out
	}
	return fill(saved, auto)
}

func or(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// keepOnlyChanges مقدارهایی را که با منبع یکی است خالی ذخیره می‌کند تا تغییر نام یا عکسِ منبع بعدا هم دیده شود.
func keepOnlyChanges(l []*PageItem, index map[string]*PageItem) {
	for _, it := range l {
		if x := index[it.Ref]; x != nil {
			if it.Title == x.Title {
				it.Title = ""
			}
			if it.Image == x.Image {
				it.Image = ""
			}
			if it.Href == x.Href {
				it.Href = ""
			}
		}
		keepOnlyChanges(it.Children, index)
	}
}

func visibleItems(l []*PageItem) []*PageItem {
	out := []*PageItem{}
	for _, it := range l {
		if !it.Hidden {
			it.Children = visibleItems(it.Children)
			out = append(out, it)
		}
	}
	return out
}

func (a *App) buildPage(ctx context.Context, page string) ([]*PageItem, error) {
	auto, err := a.autoPage(ctx, page)
	if err != nil {
		return nil, err
	}
	saved, err := a.savedPage(ctx, page)
	if err != nil {
		return nil, err
	}
	return mergePage(saved, auto), nil
}

func (a *App) ListPage(w http.ResponseWriter, r *http.Request) {
	page := chi.URLParam(r, "page")
	title, ok := listPages[page]
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.cachedOnce(w, r, 60*time.Second, func() (any, int) {
		items, err := a.visiblePage(context.WithoutCancel(r.Context()), page)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		q := r.URL.Query()
		limit, _ := strconv.Atoi(q.Get("limit"))
		if limit <= 0 { // بدون limit مثل قبل همه موردها
			return map[string]any{"title": title, "items": items}, 200
		}
		offset, _ := strconv.Atoi(q.Get("offset"))
		out, total := slicePage(items, q.Get("q"), offset, min(limit, 200))
		return map[string]any{"title": title, "items": out, "total": total}, 200
	})
}

// AdminListPage مثل ListPage است ولی موردهای پنهان را هم دارد و کش نمی‌شود.
func (a *App) AdminListPage(w http.ResponseWriter, r *http.Request) {
	page := chi.URLParam(r, "page")
	title, ok := listPages[page]
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	items, err := a.buildPage(r.Context(), page)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, map[string]any{"title": title, "items": items})
}

// safeLink فقط مسیر داخلی یا http(s) را می‌پذیرد (نه javascript: و مانند آن).
func safeLink(s string) bool {
	return (strings.HasPrefix(s, "/") && !strings.HasPrefix(s, "//")) || strings.HasPrefix(s, "https://") || strings.HasPrefix(s, "http://")
}

func (a *App) SavePage(w http.ResponseWriter, r *http.Request) {
	page := chi.URLParam(r, "page")
	if _, ok := listPages[page]; !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	var in struct {
		Items []*PageItem `json:"items"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	var valid func([]*PageItem, int) bool
	valid = func(l []*PageItem, depth int) bool {
		for _, it := range l {
			if it == nil || strings.TrimSpace(it.Title) == "" || !safeLink(it.Href) || (it.Image != "" && !safeLink(it.Image)) || depth > 2 || !valid(it.Children, depth+1) {
				return false
			}
		}
		return true
	}
	if !valid(in.Items, 0) {
		httpErr(w, 400, "هر مورد باید عنوان و لینک معتبر داشته باشد (شروع با / یا http)")
		return
	}
	ctx := r.Context()
	auto, err := a.autoPage(ctx, page)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	keepOnlyChanges(in.Items, indexByRef(auto, map[string]*PageItem{}))
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM page_items WHERE page=$1`, page); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var insert func([]*PageItem, *int64) error
	insert = func(l []*PageItem, parent *int64) error {
		for i, it := range l {
			var id int64
			if err := tx.QueryRow(ctx, `INSERT INTO page_items(page,parent_id,title,image_url,href,hidden,position,ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
				page, parent, strings.TrimSpace(it.Title), it.Image, it.Href, it.Hidden, i, it.Ref).Scan(&id); err != nil {
				return err
			}
			if err := insert(it.Children, &id); err != nil {
				return err
			}
		}
		return nil
	}
	if insert(in.Items, nil) != nil || tx.Commit(ctx) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// UploadPageImage عکس موردهای برگه را جدا از گالری عمومی ذخیره می‌کند (حداکثر ۵ مگابایت).
func (a *App) UploadPageImage(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 5<<20)
	f, _, err := r.FormFile("file")
	if err != nil {
		httpErr(w, 400, "تصویر لازم است (حداکثر ۵ مگابایت)")
		return
	}
	defer f.Close()
	b, err := io.ReadAll(f)
	if err != nil {
		httpErr(w, 400, "خطا در خواندن فایل")
		return
	}
	ext := map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}[http.DetectContentType(b)]
	if ext == "" {
		httpErr(w, 400, "فقط JPG، PNG و WebP")
		return
	}
	dir := filepath.Join(a.Cfg.MediaRoot, "pages")
	name := randHex(10) + ext
	if os.MkdirAll(dir, 0o755) != nil || os.WriteFile(filepath.Join(dir, name), b, 0o644) != nil {
		httpErr(w, 500, "خطای ذخیره فایل")
		return
	}
	if webpConvertible(ext) {
		if nf, _, err := replaceWithWebP(filepath.Join(dir, name)); err == nil {
			name = filepath.Base(nf)
		}
	}
	writeJSON(w, 200, map[string]string{"url": a.Cfg.MediaBaseURL + "/pages/" + name})
}
