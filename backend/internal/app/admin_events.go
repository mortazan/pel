package app

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type eventIn struct {
	Title        string `json:"title"`
	Occasion     string `json:"occasion"`
	Date         string `json:"date"`
	HijriLabel   string `json:"hijri_label"`
	ShamsiLabel  string `json:"shamsi_label"`
	Description  string `json:"description"`
	CategorySlug string `json:"category_slug"`
}

func (e eventIn) valid() bool {
	if strings.TrimSpace(e.Title) == "" {
		return false
	}
	_, err := time.Parse("2006-01-02", e.Date)
	return err == nil
}

func (a *App) AdminEvents(w http.ResponseWriter, r *http.Request) {
	sql := `SELECT id,title,COALESCE(occasion,'') AS occasion,event_date,COALESCE(hijri_label,'') AS hijri_label,COALESCE(shamsi_label,'') AS shamsi_label,
COALESCE(description,'') AS description,COALESCE(category_slug,'') AS category_slug FROM events`
	if r.URL.Query().Get("past") == "1" {
		a.respondRows(w, r, sql+` ORDER BY event_date DESC LIMIT 500`)
		return
	}
	a.respondRows(w, r, sql+` WHERE event_date >= current_date - 30 ORDER BY event_date,id LIMIT 500`)
}

func (a *App) UpdateEvent(w http.ResponseWriter, r *http.Request) {
	var in eventIn
	if !decode(r, &in) || !in.valid() {
		httpErr(w, 400, "title و date (YYYY-MM-DD) لازم است")
		return
	}
	_, err := a.DB.Exec(r.Context(), `UPDATE events SET title=$2,occasion=$3,event_date=$4::date,hijri_label=$5,shamsi_label=$6,description=$7,category_slug=$8 WHERE id=$1`,
		pid(r, "id"), in.Title, in.Occasion, in.Date, in.HijriLabel, in.ShamsiLabel, in.Description, in.CategorySlug)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DeleteEvent(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM events WHERE id=$1`, pid(r, "id"))
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// BulkEvents چند مناسبت را در یک تراکنش ثبت می‌کند (حداکثر ۵۰۰).
func (a *App) BulkEvents(w http.ResponseWriter, r *http.Request) {
	var in []eventIn
	if !decode(r, &in) || len(in) == 0 || len(in) > 500 {
		httpErr(w, 400, "آرایه‌ای از ۱ تا ۵۰۰ مناسبت لازم است")
		return
	}
	for i, e := range in {
		if !e.valid() {
			httpErr(w, 400, fmt.Sprintf("ردیف %d نامعتبر است", i+1))
			return
		}
	}
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(r.Context())
	for _, e := range in {
		if _, err := tx.Exec(r.Context(), `INSERT INTO events(title,occasion,event_date,hijri_label,shamsi_label,description,category_slug) VALUES($1,$2,$3::date,$4,$5,$6,$7)`,
			e.Title, e.Occasion, e.Date, e.HijriLabel, e.ShamsiLabel, e.Description, e.CategorySlug); err != nil {
			httpErr(w, 500, "ثبت ناموفق بود")
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]int{"created": len(in)})
}

// ---------- نقشه سایت (ایندکس + صفحه‌های ۴۰ هزارتایی؛ حد هر فایل ۵۰ هزار آدرس است) ----------

const sitemapPage = 40000

func (a *App) smLoc(path, lastmod string) string {
	p := (&url.URL{Path: path}).EscapedPath()
	p = strings.NewReplacer("&", "&amp;", "'", "&apos;", "\"", "&quot;", "<", "&lt;", ">", "&gt;").Replace(p)
	if lastmod != "" {
		return fmt.Sprintf("<url><loc>%s%s</loc><lastmod>%s</lastmod></url>", a.Cfg.SiteURL, p, lastmod)
	}
	return fmt.Sprintf("<url><loc>%s%s</loc></url>", a.Cfg.SiteURL, p)
}

func writeXML(w http.ResponseWriter, body string) {
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	w.Header().Set("Cache-Control", "public, s-maxage=3600")
	w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>` + body))
}

func (a *App) Sitemap(w http.ResponseWriter, r *http.Request) {
	var n int
	a.DB.QueryRow(r.Context(), `SELECT count(*) FROM media WHERE status='published'`).Scan(&n)
	pages := (n + sitemapPage - 1) / sitemapPage
	var b strings.Builder
	b.WriteString(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	fmt.Fprintf(&b, "<sitemap><loc>%s/api/sitemaps/pages.xml</loc></sitemap>", a.Cfg.SiteURL)
	for i := 1; i <= pages; i++ {
		fmt.Fprintf(&b, "<sitemap><loc>%s/api/sitemaps/media-%d.xml</loc></sitemap>", a.Cfg.SiteURL, i)
	}
	b.WriteString("</sitemapindex>")
	writeXML(w, b.String())
}

func (a *App) SitemapPart(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSuffix(chi.URLParam(r, "name"), ".xml")
	var b strings.Builder
	b.WriteString(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	switch {
	case name == "pages":
		for _, p := range []string{"/", "/browse", "/speeches", "/madahan", "/sokhanranan", "/events", "/styles", "/collections", "/calendar", "/gallery", "/store", "/live", "/radio", "/poets", "/heyat-ha", "/reels"} {
			b.WriteString(a.smLoc(p, ""))
		}
		for _, q := range []struct{ sql, prefix string }{
			{`SELECT slug FROM artists WHERE role<>'sokhanran'`, "/madahan/"}, {`SELECT slug FROM artists WHERE role='sokhanran'`, "/sokhanranan/"}, {`SELECT slug FROM categories WHERE kind='style'`, "/styles/"}, {`SELECT slug FROM categories WHERE kind='occasion'`, "/events/"}, {`SELECT slug FROM smart_playlists`, "/collections/"}, {`SELECT slug FROM products`, "/store/"}, {`SELECT slug FROM poets`, "/poets/"}, {`SELECT slug FROM hayats`, "/heyat-ha/"}, {`SELECT slug FROM reels WHERE status='published' ORDER BY id DESC LIMIT 5000`, "/reels/"},
		} {
			if rows, err := a.rowsJSON(r.Context(), q.sql); err == nil {
				for _, x := range rows {
					b.WriteString(a.smLoc(q.prefix+fmt.Sprint(x["slug"]), ""))
				}
			}
		}
	case strings.HasPrefix(name, "media-"):
		pg, err := strconv.Atoi(strings.TrimPrefix(name, "media-"))
		if err != nil || pg < 1 {
			httpErr(w, 404, "یافت نشد")
			return
		}
		rows, err := a.rowsJSON(r.Context(), `SELECT slug,COALESCE(published_at,created_at) AS ts FROM media WHERE status='published' ORDER BY id LIMIT $1 OFFSET $2`,
			sitemapPage, (pg-1)*sitemapPage)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
		for _, m := range rows {
			ts, _ := m["ts"].(time.Time)
			b.WriteString(a.smLoc("/m/"+fmt.Sprint(m["slug"]), ts.Format("2006-01-02")))
		}
	default:
		httpErr(w, 404, "یافت نشد")
		return
	}
	b.WriteString("</urlset>")
	writeXML(w, b.String())
}
