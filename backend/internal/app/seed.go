package app

import (
	"context"
	"embed"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
)

// فهرست‌های برگه‌های سایت قبلی (pelan3.com): نام، همان slug قدیمی و عکس پروفایل (در صورت موجود بودن).
//
//go:embed seed
var seedFS embed.FS

type seedItem struct {
	Slug   string `json:"slug"`
	Name   string `json:"name"`
	Parent string `json:"parent"`
	Image  string `json:"image"`
}

// ImportOldSite فقط موردهای ناموجود را می‌سازد و عکس را فقط جای خالی می‌گذارد؛ اجرای دوباره بی‌خطر است.
func (a *App) ImportOldSite(w http.ResponseWriter, r *http.Request) {
	b, err := seedFS.ReadFile("seed/seed.json")
	var data map[string][]seedItem
	if err != nil || json.Unmarshal(b, &data) != nil {
		httpErr(w, 500, "فهرست داخلی خوانده نشد")
		return
	}
	ctx := r.Context()
	dir := filepath.Join(a.Cfg.MediaRoot, "pages")
	if os.MkdirAll(dir, 0o755) != nil {
		httpErr(w, 500, "خطای ذخیره فایل")
		return
	}
	image := func(name string) string {
		if name == "" {
			return ""
		}
		img, err := seedFS.ReadFile("seed/img/" + name)
		if err != nil || os.WriteFile(filepath.Join(dir, "old-"+name), img, 0o644) != nil {
			return ""
		}
		return a.Cfg.MediaBaseURL + "/pages/old-" + name
	}
	created, err := a.importSeed(ctx, data, image)
	if err != nil {
		httpErr(w, 500, "ورود فهرست ناموفق بود: "+err.Error())
		return
	}
	a.invalidateLists(r)
	go a.runReindex()
	writeJSON(w, 200, map[string]any{"ok": true, "created": created})
}

func (a *App) importSeed(ctx context.Context, data map[string][]seedItem, image func(string) string) (int, error) {
	created := 0
	// run ابتدا با INSERT می‌سازد و سپس عکس خالی را پر می‌کند
	run := func(insert, setImage string, slug, img string, args ...any) error {
		tag, err := a.DB.Exec(ctx, insert, args...)
		if err != nil {
			return err
		}
		created += int(tag.RowsAffected())
		if img != "" {
			_, err = a.DB.Exec(ctx, setImage, slug, img)
		}
		return err
	}
	// موردهای آزمایشی (demo-…) که هم‌نام فهرست قدیم‌اند نشانی قدیمی می‌گیرند تا تکراری ساخته نشود و پیوندهای قبلی کار کنند
	adopt := func(table, filter, slug, name string, args ...any) error {
		_, err := a.DB.Exec(ctx, `UPDATE `+table+` SET slug=$1 WHERE id=(SELECT id FROM `+table+` WHERE name=$2 AND slug LIKE 'demo-%'`+filter+` LIMIT 1)
AND NOT EXISTS (SELECT 1 FROM `+table+` WHERE slug=$1)`, append([]any{slug, name}, args...)...)
		return err
	}
	for _, role := range []string{"madah", "sokhanran"} {
		for _, x := range data[role] {
			if err := adopt("artists", " AND role=$3", x.Slug, x.Name, role); err != nil {
				return created, err
			}
			if err := run(`INSERT INTO artists(slug,name,role) SELECT $1,$2,$3 WHERE NOT EXISTS (SELECT 1 FROM artists WHERE slug=$1 OR (name=$2 AND role=$3))`,
				`UPDATE artists SET avatar_url=$2 WHERE slug=$1 AND COALESCE(avatar_url,'')=''`, x.Slug, image(x.Image), x.Slug, x.Name, role); err != nil {
				return created, err
			}
		}
	}
	for _, x := range data["poet"] {
		if err := adopt("poets", "", x.Slug, x.Name); err != nil {
			return created, err
		}
		if err := run(`INSERT INTO poets(slug,name,name_norm,bio,avatar_url,era) VALUES($1,$2,$3,'','','') ON CONFLICT DO NOTHING`,
			`UPDATE poets SET avatar_url=$2 WHERE slug=$1 AND COALESCE(avatar_url,'')=''`, x.Slug, image(x.Image), x.Slug, x.Name, normFA(x.Name)); err != nil {
			return created, err
		}
	}
	for _, x := range data["hayat"] {
		if err := adopt("hayats", "", x.Slug, x.Name); err != nil {
			return created, err
		}
		if err := run(`INSERT INTO hayats(slug,name,city,description,avatar_url,cover_url,schedule,address) SELECT $1,$2,'','','','','','' WHERE NOT EXISTS (SELECT 1 FROM hayats WHERE slug=$1 OR name=$2)`,
			`UPDATE hayats SET avatar_url=$2 WHERE slug=$1 AND COALESCE(avatar_url,'')=''`, x.Slug, image(x.Image), x.Slug, x.Name); err != nil {
			return created, err
		}
	}
	// مناسبت‌های آزمایشی که نامشان کمی با فهرست قدیم فرق دارد
	for demo, slug := range map[string]string{"demo-rajab": "rajab", "demo-ramadan": "ramadan", "demo-shaban": "shaban", "demo-arbaeen": "arbaein", "demo-ghadir": "eid-ghadir"} {
		for _, x := range data["occasion"] {
			if x.Slug != slug {
				continue
			}
			if _, err := a.DB.Exec(ctx, `UPDATE categories SET slug=$1, name=$2 WHERE slug=$3 AND kind='occasion' AND NOT EXISTS (SELECT 1 FROM categories WHERE slug=$1 OR (name=$2 AND kind='occasion'))`, x.Slug, x.Name, demo); err != nil {
				return created, err
			}
		}
	}
	for _, kind := range []string{"style", "occasion"} {
		names := map[string]string{}
		for _, x := range data[kind] {
			names[x.Slug] = x.Name
			if err := adopt("categories", " AND kind=$3", x.Slug, x.Name, kind); err != nil {
				return created, err
			}
			// دسته‌های مادر در فهرست پیش از زیرمجموعه‌ها آمده‌اند
			if err := run(`INSERT INTO categories(slug,name,kind,parent_id) SELECT $1,$2,$3,(SELECT id FROM categories WHERE kind=$3 AND (slug=NULLIF($4,'') OR name=NULLIF($5,'')) ORDER BY (slug=$4) DESC LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE slug=$1 OR (name=$2 AND kind=$3))`,
				`UPDATE categories SET image_url=$2 WHERE slug=$1 AND image_url=''`, x.Slug, image(x.Image), x.Slug, x.Name, kind, x.Parent, names[x.Parent]); err != nil {
				return created, err
			}
			if x.Parent == "" {
				continue
			}
			// مناسبت یا سبکی که از قبل بوده و مادر ندارد زیر مادرش می‌رود
			if _, err := a.DB.Exec(ctx, `UPDATE categories c SET parent_id=p.id FROM (SELECT id FROM categories WHERE kind=$2 AND (slug=$3 OR name=$4) ORDER BY (slug=$3) DESC LIMIT 1) p
WHERE c.slug=$1 AND c.kind=$2 AND c.parent_id IS NULL AND c.id<>p.id`, x.Slug, kind, x.Parent, names[x.Parent]); err != nil {
				return created, err
			}
		}
	}
	if err := a.fillOccasionDates(ctx); err != nil {
		return created, err
	}
	return created, nil
}
