package app

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

func readJSONBody(w http.ResponseWriter, r *http.Request, max int64) ([]byte, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, max)
	b, err := io.ReadAll(r.Body)
	if err != nil || !json.Valid(b) {
		httpErr(w, 400, "JSON نامعتبر یا بسیار بزرگ")
		return nil, false
	}
	return b, true
}

func (a *App) StudioTemplates(w http.ResponseWriter, r *http.Request) {
	if o := r.URL.Query().Get("occasion"); o != "" {
		a.respondRows(w, r, `SELECT id,slug,title,occasion,doc,COALESCE(preview_url,'') AS preview_url FROM studio_templates WHERE occasion=$1 ORDER BY id DESC`, o)
		return
	}
	a.respondRows(w, r, `SELECT id,slug,title,occasion,doc,COALESCE(preview_url,'') AS preview_url FROM studio_templates ORDER BY id DESC LIMIT 200`)
}

func (a *App) AdminCreateTemplate(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Slug       string          `json:"slug"`
		Title      string          `json:"title"`
		Occasion   string          `json:"occasion"`
		Doc        json.RawMessage `json:"doc"`
		PreviewURL string          `json:"preview_url"`
	}
	if !decode(r, &in) || in.Slug == "" || in.Title == "" || len(in.Doc) == 0 {
		httpErr(w, 400, "slug، title و doc لازم است")
		return
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO studio_templates(slug,title,occasion,doc,preview_url) VALUES($1,$2,$3,$4::jsonb,$5)
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title,occasion=EXCLUDED.occasion,doc=EXCLUDED.doc,preview_url=EXCLUDED.preview_url`,
		in.Slug, in.Title, in.Occasion, string(in.Doc), in.PreviewURL)
	if err != nil {
		httpErr(w, 400, "doc نامعتبر")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// پروژه‌های طراحی کاربر (سند ویرایشگر به‌صورت JSON ذخیره می‌شود و رندر در سمت کلاینت انجام می‌شود).

func (a *App) ProjectsList(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,title,updated_at FROM studio_projects WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 200`, uid(r))
}

func (a *App) ProjectGet(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT id,title,doc,updated_at FROM studio_projects WHERE id=$1 AND user_id=$2`, pid(r, "id"), uid(r))
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	writeJSON(w, 200, rows[0])
}

func (a *App) ProjectSave(w http.ResponseWriter, r *http.Request) {
	b, ok := readJSONBody(w, r, 512<<10)
	if !ok {
		return
	}
	var in struct {
		Title string          `json:"title"`
		Doc   json.RawMessage `json:"doc"`
	}
	if json.Unmarshal(b, &in) != nil || len(in.Doc) == 0 {
		httpErr(w, 400, "title و doc لازم است")
		return
	}
	if strings.TrimSpace(in.Title) == "" {
		in.Title = "بدون عنوان"
	}
	id := pid(r, "id")
	if id == 0 {
		a.DB.QueryRow(r.Context(), `INSERT INTO studio_projects(user_id,title,doc) VALUES($1,$2,$3::jsonb) RETURNING id`, uid(r), in.Title, string(in.Doc)).Scan(&id)
	} else {
		a.DB.Exec(r.Context(), `UPDATE studio_projects SET title=$3,doc=$4::jsonb,updated_at=now() WHERE id=$1 AND user_id=$2`, id, uid(r), in.Title, string(in.Doc))
	}
	writeJSON(w, 200, map[string]int64{"id": id})
}

func (a *App) ProjectDelete(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM studio_projects WHERE id=$1 AND user_id=$2`, pid(r, "id"), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) BrandKitGet(w http.ResponseWriter, r *http.Request) {
	var raw []byte
	if a.DB.QueryRow(r.Context(), `SELECT kit FROM brand_kits WHERE user_id=$1`, uid(r)).Scan(&raw) != nil {
		raw = []byte(`{}`)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Write(raw)
}

func (a *App) BrandKitPut(w http.ResponseWriter, r *http.Request) {
	b, ok := readJSONBody(w, r, 64<<10)
	if !ok {
		return
	}
	a.DB.Exec(r.Context(), `INSERT INTO brand_kits(user_id,kit) VALUES($1,$2::jsonb) ON CONFLICT (user_id) DO UPDATE SET kit=EXCLUDED.kit`, uid(r), string(b))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ---------- دفترچه اشعار (بخش آموزش و تمرین) ----------

func (a *App) PoemsList(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,title,body,updated_at FROM poems WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 500`, uid(r))
}

func (a *App) PoemSave(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Title string `json:"title"`
		Body  string `json:"body"`
	}
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" || len(in.Body) > 50000 {
		httpErr(w, 400, "عنوان لازم است و متن نباید بیش از حد بزرگ باشد")
		return
	}
	id := pid(r, "id")
	if id == 0 {
		a.DB.QueryRow(r.Context(), `INSERT INTO poems(user_id,title,body) VALUES($1,$2,$3) RETURNING id`, uid(r), in.Title, in.Body).Scan(&id)
	} else {
		a.DB.Exec(r.Context(), `UPDATE poems SET title=$3,body=$4,updated_at=now() WHERE id=$1 AND user_id=$2`, id, uid(r), in.Title, in.Body)
	}
	writeJSON(w, 200, map[string]int64{"id": id})
}

func (a *App) PoemDelete(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM poems WHERE id=$1 AND user_id=$2`, pid(r, "id"), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}
