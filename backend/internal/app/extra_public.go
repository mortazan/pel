package app

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

// EventsRange مناسبت‌های یک بازه (حداکثر ۶۲ روز) را برای نمای ماهانه تقویم برمی‌گرداند.
func (a *App) EventsRange(w http.ResponseWriter, r *http.Request) {
	from, e1 := time.Parse("2006-01-02", r.URL.Query().Get("from"))
	to, e2 := time.Parse("2006-01-02", r.URL.Query().Get("to"))
	if e1 != nil || e2 != nil || to.Before(from) || to.Sub(from) > 62*24*time.Hour {
		httpErr(w, 400, "from و to (YYYY-MM-DD، حداکثر ۶۲ روز) لازم است")
		return
	}
	w.Header().Set("Cache-Control", "public, s-maxage=300")
	a.respondRows(w, r, `SELECT id,title,occasion,event_date,hijri_label,shamsi_label,description,category_slug FROM events
WHERE event_date BETWEEN $1::date AND $2::date ORDER BY event_date,id`, from.Format("2006-01-02"), to.Format("2006-01-02"))
}

func (a *App) ProductGet(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT id,slug,title,kind,price,COALESCE(preview_url,'') AS preview_url,meta FROM products WHERE slug=$1`, chi.URLParam(r, "slug"))
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	w.Header().Set("Cache-Control", "public, s-maxage=120")
	writeJSON(w, 200, rows[0])
}

func (a *App) MyPurchases(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	a.respondRows(w, r, `SELECT p.slug FROM purchases u JOIN products p ON p.id=u.product_id WHERE u.user_id=$1`, uid(r))
}
