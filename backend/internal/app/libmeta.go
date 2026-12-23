package app

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"sync"
	"time"
)

// نقشه عمومی «مسیر فایل → عنوان (alt) و راهنما (title)» برای تصویرها و ویدیوهای کتابخانه.
// سایت عمومی این نقشه را می‌گیرد و روی تگ‌های img و تصویرهای پس‌زمینه اعمال می‌کند.
var libMeta struct {
	sync.Mutex
	at  time.Time
	buf []byte
}

func libMetaDrop() {
	libMeta.Lock()
	libMeta.buf = nil
	libMeta.Unlock()
}

// LibMetaPublic GET /lib-meta
func (a *App) LibMetaPublic(w http.ResponseWriter, r *http.Request) {
	libMeta.Lock()
	defer libMeta.Unlock()
	if libMeta.buf == nil || time.Since(libMeta.at) > 2*time.Minute {
		out := map[string][2]string{}
		rows, err := a.DB.Query(r.Context(), `SELECT path,alt,title FROM lib_files
WHERE public AND kind IN ('image','video') AND (alt<>'' OR title<>'') ORDER BY updated_at DESC LIMIT 20000`)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
		for rows.Next() {
			var p, al, ti string
			if rows.Scan(&p, &al, &ti) == nil {
				out[filepath.ToSlash(p)] = [2]string{al, ti}
			}
		}
		rows.Close()
		b, _ := json.Marshal(map[string]any{"items": out})
		libMeta.buf, libMeta.at = b, time.Now()
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300")
	w.Write(libMeta.buf)
}
