package app

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

var tagGroups = map[string]bool{"topic": true, "occasion": true, "mood": true, "style": true, "person": true, "place": true}

// tagSlug برای نام تگ نشانی ثابت می‌سازد (بدون پسوند تصادفی، تا همان نام همیشه همان تگ باشد).
func tagSlug(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range normFA(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			dash = false
		} else if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if utf8.RuneCountInString(out) > 60 {
		out = strings.Trim(string([]rune(out)[:60]), "-")
	}
	return out
}

func cleanTagName(s string) string {
	s = strings.Join(strings.Fields(strings.TrimPrefix(strings.TrimSpace(s), "#")), " ")
	return clip(s, 40)
}

// ---------- عمومی ----------

// PublicTags فهرست تگ‌هایی که حداقل یک اثر منتشرشده دارند. پارامترها: group، q، featured=1، limit
func (a *App) PublicTags(w http.ResponseWriter, r *http.Request) {
	a.cachedOnce(w, r, tagTTL, func() (any, int) {
	ctx := context.WithoutCancel(r.Context())
	q := r.URL.Query()
	sql := `SELECT t.slug,t.name,t.grp,t.featured,count(m.id) AS count FROM tags t
JOIN media_tags mt ON mt.tag_id=t.id JOIN media m ON m.id=mt.media_id AND m.status='published' WHERE true`
	args := []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		sql += " AND " + strings.ReplaceAll(cond, "$N", "$"+itoa(len(args)))
	}
	if g := q.Get("group"); tagGroups[g] {
		add("t.grp=$N", g)
	}
	if q.Get("featured") == "1" {
		sql += " AND t.featured"
	}
	if s := strings.TrimSpace(clip(q.Get("q"), 40)); s != "" {
		like := "%" + strings.NewReplacer("%", "", "_", "").Replace(s) + "%"
		add("(t.name ILIKE $N OR EXISTS (SELECT 1 FROM unnest(t.aliases) al WHERE al ILIKE $N))", like)
	}
	args = append(args, intParam(q.Get("limit"), 40, 1, 200))
	sql += " GROUP BY t.id ORDER BY t.featured DESC, count(m.id) DESC, t.name LIMIT $" + itoa(len(args))
	rows, err := a.rowsJSON(ctx, sql, args...)
	if err != nil {
		return map[string]string{"error": "خطای سرور"}, 500
	}
	return rows, 200
	})
}

// TagGet اطلاعات یک تگ و تگ‌های هم‌رخداد با آن (برای صفحه تگ).
func (a *App) TagGet(w http.ResponseWriter, r *http.Request) {
	a.cachedOnce(w, r, tagTTL, func() (any, int) {
		ctx := context.WithoutCancel(r.Context())
		slug := chi.URLParam(r, "slug")
		rows, err := a.rowsJSON(ctx, `SELECT id,slug,name,grp FROM tags WHERE slug=$1`, slug)
		if err != nil || len(rows) == 0 {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		rel, err := a.rowsJSON(ctx, `SELECT t.slug,t.name,count(*) AS count FROM media_tags a JOIN media_tags b ON a.media_id=b.media_id AND b.tag_id<>a.tag_id
JOIN tags t ON t.id=b.tag_id JOIN media m ON m.id=a.media_id AND m.status='published' WHERE a.tag_id=$1 GROUP BY t.id ORDER BY count(*) DESC LIMIT 12`, rows[0]["id"])
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		delete(rows[0], "id")
		return map[string]any{"tag": rows[0], "related": rel}, 200
	})
}

func (a *App) MediaTagsPublic(w http.ResponseWriter, r *http.Request) {
	id, ok := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.respondRows(w, r, `SELECT t.slug,t.name,t.grp FROM media_tags mt JOIN tags t ON t.id=mt.tag_id WHERE mt.media_id=$1 ORDER BY t.featured DESC,t.name`, id)
}

// ---------- مدیریت ----------

func (a *App) AdminTags(w http.ResponseWriter, r *http.Request) {
	sql := `SELECT t.id,t.slug,t.name,t.grp,t.aliases,t.featured,count(mt.media_id) AS count FROM tags t LEFT JOIN media_tags mt ON mt.tag_id=t.id WHERE true`
	args := []any{}
	if s := strings.TrimSpace(clip(r.URL.Query().Get("q"), 40)); s != "" {
		args = append(args, "%"+strings.NewReplacer("%", "", "_", "").Replace(s)+"%")
		sql += " AND (t.name ILIKE $1 OR EXISTS (SELECT 1 FROM unnest(t.aliases) al WHERE al ILIKE $1))"
	}
	sql += " GROUP BY t.id ORDER BY t.name LIMIT 1000"
	a.respondRows(w, r, sql, args...)
}

type tagIn struct {
	Name     string   `json:"name"`
	Grp      string   `json:"grp"`
	Aliases  []string `json:"aliases"`
	Featured bool     `json:"featured"`
}

func (in *tagIn) clean() bool {
	in.Name = cleanTagName(in.Name)
	if tagSlug(in.Name) == "" {
		return false
	}
	if !tagGroups[in.Grp] {
		in.Grp = "topic"
	}
	al := []string{}
	seen := map[string]bool{}
	for _, x := range in.Aliases {
		if x = cleanTagName(x); x != "" && !seen[normFA(x)] && len(al) < 20 {
			seen[normFA(x)] = true
			al = append(al, x)
		}
	}
	in.Aliases = al
	return true
}

func (a *App) CreateTag(w http.ResponseWriter, r *http.Request) {
	var in tagIn
	if !decode(r, &in) || !in.clean() {
		httpErr(w, 400, "نام تگ لازم است")
		return
	}
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO tags(slug,name,grp,aliases,featured) VALUES($1,$2,$3,$4,$5) ON CONFLICT (slug) DO NOTHING RETURNING id`,
		tagSlug(in.Name), in.Name, in.Grp, in.Aliases, in.Featured).Scan(&id)
	if err != nil {
		httpErr(w, 409, "این تگ از قبل وجود دارد")
		return
	}
	writeJSON(w, 201, map[string]any{"id": id, "slug": tagSlug(in.Name)})
}

func (a *App) UpdateTag(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var in tagIn
	if !decode(r, &in) || !in.clean() {
		httpErr(w, 400, "نام تگ لازم است")
		return
	}
	// نشانی تگ ثابت می‌ماند تا پیوندها و بوکمارک‌ها خراب نشوند؛ فقط نام و نام‌های هم‌معنی عوض می‌شود.
	tg, err := a.DB.Exec(r.Context(), `UPDATE tags SET name=$2,grp=$3,aliases=$4,featured=$5 WHERE id=$1`, id, in.Name, in.Grp, in.Aliases, in.Featured)
	if err != nil || tg.RowsAffected() == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	go a.reindexTag(id)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) reindexTag(id int64) {
	a.reindexWhere(`EXISTS (SELECT 1 FROM media_tags x WHERE x.media_id=m.id AND x.tag_id=$1)`, id)
}

func (a *App) mediaIDsOfTag(ctx context.Context, tagID int64) []int64 {
	rows, err := a.DB.Query(ctx, `SELECT media_id FROM media_tags WHERE tag_id=$1`, tagID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

func (a *App) reindexIDs(ids []int64) {
	for _, id := range ids {
		a.indexOne(id)
	}
}

func (a *App) DeleteTag(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	ids := a.mediaIDsOfTag(r.Context(), id)
	if _, err := a.DB.Exec(r.Context(), `DELETE FROM tags WHERE id=$1`, id); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	go a.reindexIDs(ids)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// MergeTags تگ «from» را در «to» ادغام می‌کند؛ نام و هم‌معنی‌های آن به هم‌معنی‌های مقصد اضافه می‌شود.
func (a *App) MergeTags(w http.ResponseWriter, r *http.Request) {
	var in struct{ From, To int64 }
	if !decode(r, &in) || in.From == 0 || in.To == 0 || in.From == in.To {
		httpErr(w, 400, "دو تگ متفاوت لازم است")
		return
	}
	ctx := r.Context()
	ids := a.mediaIDsOfTag(ctx, in.From)
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(ctx)
	var name string
	var al []string
	if tx.QueryRow(ctx, `SELECT name,aliases FROM tags WHERE id=$1`, in.From).Scan(&name, &al) != nil {
		httpErr(w, 404, "تگ مبدا یافت نشد")
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO media_tags(media_id,tag_id) SELECT media_id,$2 FROM media_tags WHERE tag_id=$1 ON CONFLICT DO NOTHING`, in.From, in.To); err != nil {
		httpErr(w, 404, "تگ مقصد یافت نشد")
		return
	}
	all := append([]string{name}, al...)
	if _, err := tx.Exec(ctx, `UPDATE tags SET aliases=(SELECT COALESCE(array_agg(DISTINCT x),'{}') FROM unnest(aliases||$2::text[]) x) WHERE id=$1`, in.To, all); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	tx.Exec(ctx, `DELETE FROM tags WHERE id=$1`, in.From)
	if tx.Commit(ctx) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	go a.reindexIDs(ids)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ensureTags نام‌ها را به شناسه تگ تبدیل می‌کند و تگ‌های ناموجود را می‌سازد.
func (a *App) ensureTags(ctx context.Context, names []string) []int64 {
	ids := []int64{}
	seen := map[string]bool{}
	for _, n := range names {
		n = cleanTagName(n)
		s := tagSlug(n)
		if s == "" || seen[s] || len(ids) >= 30 {
			continue
		}
		seen[s] = true
		var id int64
		if a.DB.QueryRow(ctx, `INSERT INTO tags(slug,name) VALUES($1,$2) ON CONFLICT (slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id`, s, n).Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

// SetMediaTags کل تگ‌های یک اثر را جایگزین می‌کند. بدنه: {"tags":["نام",...]}
func (a *App) SetMediaTags(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var in struct {
		Tags []string `json:"tags"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	ctx := r.Context()
	var exists bool
	a.DB.QueryRow(ctx, `SELECT true FROM media WHERE id=$1`, id).Scan(&exists)
	if !exists {
		httpErr(w, 404, "یافت نشد")
		return
	}
	ids := a.ensureTags(ctx, in.Tags)
	a.DB.Exec(ctx, `DELETE FROM media_tags WHERE media_id=$1 AND NOT (tag_id = ANY($2))`, id, ids)
	a.DB.Exec(ctx, `INSERT INTO media_tags(media_id,tag_id) SELECT $1,x FROM unnest($2::bigint[]) x ON CONFLICT DO NOTHING`, id, ids)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// BulkMediaTags افزودن/حذف تگ روی چند اثر. بدنه: {"media_ids":[],"add":["نام"],"remove":["slug"]}
func (a *App) BulkMediaTags(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaIDs []int64  `json:"media_ids"`
		Add      []string `json:"add"`
		Remove   []string `json:"remove"`
	}
	if !decode(r, &in) || len(in.MediaIDs) == 0 || len(in.MediaIDs) > 500 {
		httpErr(w, 400, "حداکثر ۵۰۰ اثر و حداقل یکی")
		return
	}
	ctx := r.Context()
	add := a.ensureTags(ctx, in.Add)
	if len(add) > 0 {
		a.DB.Exec(ctx, `INSERT INTO media_tags(media_id,tag_id) SELECT m,t FROM unnest($1::bigint[]) m, unnest($2::bigint[]) t ON CONFLICT DO NOTHING`, in.MediaIDs, add)
	}
	if len(in.Remove) > 0 {
		a.DB.Exec(ctx, `DELETE FROM media_tags WHERE media_id = ANY($1) AND tag_id IN (SELECT id FROM tags WHERE slug = ANY($2))`, in.MediaIDs, in.Remove)
	}
	go a.reindexIDs(in.MediaIDs)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// AdminMediaTags تگ‌های فعلی اثر و پیشنهاد خودکار (تگ‌هایی که نامشان در عنوان، توضیح یا متن شعر آمده).
func (a *App) AdminMediaTags(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	ctx := r.Context()
	cur, err := a.rowsJSON(ctx, `SELECT t.id,t.slug,t.name,t.grp FROM media_tags mt JOIN tags t ON t.id=mt.tag_id WHERE mt.media_id=$1 ORDER BY t.name`, id)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	have := map[string]bool{}
	for _, c := range cur {
		have[c["slug"].(string)] = true
	}
	var title, desc, lyr, ctxt string
	a.DB.QueryRow(ctx, `SELECT m.title,COALESCE(m.description,''),COALESCE(left(l.plain,20000),''),
COALESCE(ar.name,'')||' '||COALESCE(hy.name,'')||' '||COALESCE((SELECT string_agg(c.name,' ') FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id),'')
FROM media m LEFT JOIN lyrics l ON l.media_id=m.id LEFT JOIN artists ar ON ar.id=m.artist_id LEFT JOIN hayats hy ON hy.id=m.hayat_id WHERE m.id=$1`, id).Scan(&title, &desc, &lyr, &ctxt)
	type field struct {
		text string
		w    int
	}
	fields := []field{{" " + normFA(title) + " ", 4}, {" " + normFA(ctxt) + " ", 3}, {" " + normFA(desc) + " ", 2}, {" " + normFA(lyr) + " ", 1}}
	all, _ := a.rowsJSON(ctx, `SELECT slug,name,aliases FROM tags ORDER BY id LIMIT 3000`)
	type sug struct {
		Slug, Name, Where string
		score             int
	}
	var out []sug
	for _, t := range all {
		slug, _ := t["slug"].(string)
		if have[slug] {
			continue
		}
		names := []string{t["name"].(string)}
		if al, ok := t["aliases"].([]any); ok {
			for _, x := range al {
				if s, ok := x.(string); ok {
					names = append(names, s)
				}
			}
		}
		best, where := 0, ""
		for _, n := range names {
			nn := normFA(n)
			if utf8.RuneCountInString(nn) < 3 {
				continue
			}
			for i, f := range fields {
				if strings.Contains(f.text, " "+nn+" ") && f.w > best {
					best, where = f.w, []string{"عنوان", "موضوع و مداح", "توضیحات", "متن شعر"}[i]
				}
			}
		}
		if best > 0 {
			out = append(out, sug{Slug: slug, Name: t["name"].(string), Where: where, score: best})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].score > out[j].score })
	if len(out) > 12 {
		out = out[:12]
	}
	sugs := []map[string]string{}
	for _, s := range out {
		sugs = append(sugs, map[string]string{"slug": s.Slug, "name": s.Name, "where": s.Where})
	}
	writeJSON(w, 200, map[string]any{"tags": cur, "suggestions": sugs})
}

func itoa(n int) string { return strconv.Itoa(n) }
