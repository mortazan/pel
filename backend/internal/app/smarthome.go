package app

// نمایش هوشمند: مناسبت‌های نزدیک به تاریخ امروز + علاقه بازدیدکننده (مداح، سخنران، شاعر، هیئت، سبک و برچسب).
// بازدیدهای مهمان در مرورگر خودش می‌ماند و فقط همراه درخواست برای مرتب‌سازی فرستاده می‌شود؛ ذخیره نمی‌شود.

import (
	"context"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

type smartSection struct {
	Title string           `json:"title"`
	Slug  string           `json:"slug,omitempty"`
	Items []map[string]any `json:"items"`
}

type smartOcc struct {
	id         int64
	slug, name string
	w          float64
}

const smartRow = 14

func (a *App) activeOccasions(ctx context.Context, now time.Time) ([]smartOcc, error) {
	offset := a.hijriOffset(ctx)
	// رویدادهای «تقویم مناسبتی» که دسته دارند هم همان دسته را فعال می‌کنند
	rows, err := a.DB.Query(ctx, `SELECT c.id,c.slug,c.name,COALESCE(c.hijri_month,0),COALESCE(c.hijri_day,0),
CASE WHEN c.hijri_month IS NULL THEN COALESCE((SELECT min(e.event_date - $1::date) FROM events e WHERE e.category_slug=c.slug AND e.event_date BETWEEN $1::date-2 AND $1::date+7),99) ELSE 99 END
FROM categories c WHERE c.kind IN ('occasion','topic','style') AND (c.hijri_month IS NOT NULL OR EXISTS (SELECT 1 FROM events e WHERE e.category_slug=c.slug))`,
		now.In(tehran).Format("2006-01-02"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []smartOcc{}
	for rows.Next() {
		var o smartOcc
		var m, d, ev int
		if err := rows.Scan(&o.id, &o.slug, &o.name, &m, &d, &ev); err != nil {
			return nil, err
		}
		o.w = occasionWeight(m, d, offset, now)
		if ev >= 0 && ev <= 7 {
			o.w = max(o.w, 1-0.1*float64(ev))
		} else if ev < 0 {
			o.w = max(o.w, 0.4)
		}
		if o.w > 0 {
			out = append(out, o)
		}
	}
	return out, rows.Err()
}

// seenKeys ورودی مرورگر را محدود و تفکیک می‌کند: "a:slug" → تعداد بازدید.
func seenKeys(seen map[string]int) map[string]map[string]float64 {
	out := map[string]map[string]float64{}
	keys := make([]string, 0, len(seen))
	for k := range seen {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if seen[keys[i]] != seen[keys[j]] {
			return seen[keys[i]] > seen[keys[j]]
		}
		return keys[i] < keys[j]
	})
	n := 0
	for _, k := range keys {
		t, slug, ok := strings.Cut(k, ":")
		if !ok || len(t) != 1 || !strings.Contains("maphct", t) || slug == "" || len(slug) > 200 || seen[k] < 1 {
			continue
		}
		if out[t] == nil {
			out[t] = map[string]float64{}
		}
		out[t][slug] = float64(min(seen[k], 10))
		if n++; n >= 60 {
			break
		}
	}
	return out
}

func (a *App) smartAffinity(ctx context.Context, u int64, seen map[string]int) recAff {
	aff := recAff{}
	learn := true
	if u > 0 {
		learn = a.learnOn(ctx, u)
		if acc, _, err := a.recAffinity(ctx, u); err == nil {
			aff = acc
		}
		hist := ""
		if learn {
			hist = ` UNION ALL (SELECT media_id FROM history WHERE user_id=$1 AND played_at > now() - interval '120 days' ORDER BY played_at DESC LIMIT 200)`
		}
		a.addAff(ctx, aff, `SELECT 't', t.tag_id, count(*)::float8 FROM (SELECT media_id FROM favorites WHERE user_id=$1
UNION ALL SELECT target_id FROM likes WHERE user_id=$1 AND target_type='media'`+hist+`) s JOIN media_tags t ON t.media_id=s.media_id GROUP BY t.tag_id`, u)
	}
	if !learn {
		return aff
	}
	for t, m := range seenKeys(seen) {
		slugs, ns := []string{}, []float64{}
		for s, n := range m {
			slugs, ns = append(slugs, s), append(ns, n)
		}
		in := ` FROM unnest($1::text[], $2::float8[]) AS v(s,n) JOIN `
		switch t {
		case "a", "p", "h", "c", "t":
			table := map[string]string{"a": "artists", "p": "poets", "h": "hayats", "c": "categories", "t": "tags"}[t]
			// بازدید مستقیم صفحه یک مداح یا برچسب پررنگ‌تر از بازدید یک اثر است
			a.addAff(ctx, aff, `SELECT '`+t+`', x.id, 2*v.n`+in+table+` x ON x.slug=v.s`, slugs, ns)
		case "m":
			for k, q := range map[string]string{
				"a": "media_artists y ON y.media_id=x.id", "p": "media_poets y ON y.media_id=x.id", "h": "media_hayats y ON y.media_id=x.id",
				"c": "media_categories y ON y.media_id=x.id", "t": "media_tags y ON y.media_id=x.id",
			} {
				col := map[string]string{"a": "artist_id", "p": "poet_id", "h": "hayat_id", "c": "category_id", "t": "tag_id"}[k]
				a.addAff(ctx, aff, `SELECT '`+k+`', y.`+col+`, sum(v.n)::float8`+in+`media x ON x.slug=v.s JOIN `+q+` GROUP BY y.`+col, slugs, ns)
			}
		}
	}
	return aff
}

func (a *App) addAff(ctx context.Context, aff recAff, sql string, args ...any) {
	rows, err := a.DB.Query(ctx, sql, args...)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var t string
		var id int64
		var w float64
		if rows.Scan(&t, &id, &w) == nil {
			aff[affKey(t, id)] += w
		}
	}
}

// bestAff قوی‌ترین علاقه در میان چند شناسه از یک نوع.
func bestAff(aff recAff, t string, ids []int64) float64 {
	best, neg := 0.0, 0.0
	for _, id := range ids {
		v := affVal(aff[affKey(t, id)])
		best, neg = max(best, v), min(neg, v)
	}
	return best + neg
}

func (a *App) smartSections(ctx context.Context, u int64, seen map[string]int, kind string, occasionsOnly bool) (map[string]any, error) {
	now := time.Now()
	occs, err := a.activeOccasions(ctx, now)
	if err != nil {
		return nil, err
	}
	aff := a.smartAffinity(ctx, u, seen)
	sort.Slice(occs, func(i, j int) bool {
		x, y := occs[i].w+0.1*affVal(aff[affKey("c", occs[i].id)]), occs[j].w+0.1*affVal(aff[affKey("c", occs[j].id)])
		if x != y {
			return x > y
		}
		return occs[i].id < occs[j].id
	})
	if len(occs) > 12 {
		occs = occs[:12]
	}
	occIDs := []int64{}
	occW := map[int64]float64{}
	for _, o := range occs {
		occIDs, occW[o.id] = append(occIDs, o.id), o.w
	}
	arts, hays, poets, cats, tags := topIDs(aff, "a", 12), topIDs(aff, "h", 6), topIDs(aff, "p", 6), topIDs(aff, "c", 10), topIDs(aff, "t", 10)
	personalized := len(arts)+len(hays)+len(poets)+len(cats)+len(tags) > 0
	// هر منبع: تازه‌ترین‌های همان مورد؛ به‌علاوه پربازدیدها و تازه‌ها برای مهمان بدون سابقه
	source := func(n int, table, col string) string {
		return ` UNION SELECT x.id FROM unnest($` + strconv.Itoa(n) + `::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT m.id FROM ` + table +
			` y JOIN media m ON m.id=y.media_id WHERE y.` + col + `=e.i AND m.status='published' AND ($1::text='' OR m.kind=$1) ORDER BY m.id DESC LIMIT 30) x`
	}
	q := `SELECT m.id FROM (
 (SELECT id FROM media WHERE status='published' AND ($1::text='' OR kind=$1) ORDER BY views DESC LIMIT 60)
 UNION (SELECT id FROM media WHERE status='published' AND ($1::text='' OR kind=$1) ORDER BY id DESC LIMIT 60)` +
		source(2, "media_categories", "category_id") + source(3, "media_artists", "artist_id") + source(4, "media_hayats", "hayat_id") +
		source(5, "media_poets", "poet_id") + source(6, "media_categories", "category_id") + source(7, "media_tags", "tag_id") + `
) m WHERE NOT EXISTS (SELECT 1 FROM media_feedback f WHERE f.user_id=$8 AND f.media_id=m.id AND f.value<0)`
	rows, err := a.DB.Query(ctx, `SELECT m.id,m.views,COALESCE(m.artist_id,0),
(EXTRACT(EPOCH FROM now()-COALESCE(m.published_at,m.created_at))/86400.0)::float8,
ARRAY(SELECT artist_id FROM media_artists WHERE media_id=m.id), ARRAY(SELECT hayat_id FROM media_hayats WHERE media_id=m.id),
ARRAY(SELECT poet_id FROM media_poets WHERE media_id=m.id), ARRAY(SELECT category_id FROM media_categories WHERE media_id=m.id),
ARRAY(SELECT tag_id FROM media_tags WHERE media_id=m.id)
FROM media m WHERE m.id IN (`+q+`)`, kind, occIDs, arts, hays, poets, cats, tags, u)
	if err != nil {
		return nil, err
	}
	cands := []*recCand{}
	day := now.Unix() / 86400
	for rows.Next() {
		c := &recCand{}
		var as, hs, ps, ts []int64
		if err := rows.Scan(&c.ID, &c.Views, &c.ArtistID, &c.Age, &as, &hs, &ps, &c.Cats, &ts); err != nil {
			rows.Close()
			return nil, err
		}
		occ := 0.0
		for _, id := range c.Cats {
			occ = max(occ, occW[id])
		}
		c.Score = 3*occ + bestAff(aff, "a", as) + 0.8*bestAff(aff, "h", hs) + 0.7*bestAff(aff, "p", ps) + 0.5*bestAff(aff, "c", c.Cats) + 0.4*bestAff(aff, "t", ts) +
			0.15*math.Log10(1+float64(c.Views)) + 0.6*math.Exp(-c.Age/30) + float64((c.ID*17+day*13)%100)/100*0.3
		cands = append(cands, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(cands, func(i, j int) bool { return cands[i].Score > cands[j].Score })

	used := map[int64]bool{}
	sections := []smartSection{}
	take := func(match func(*recCand) bool) ([]map[string]any, error) {
		pool := []*recCand{}
		for _, c := range cands {
			if !used[c.ID] && match(c) {
				pool = append(pool, c)
			}
		}
		ids := []int64{}
		for _, c := range pickDiverse(pool, smartRow) {
			ids, used[c.ID] = append(ids, c.ID), true
		}
		if len(ids) == 0 {
			return nil, nil
		}
		return a.rowsJSON(ctx, `SELECT `+cardCols+` FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.id = ANY($1) ORDER BY array_position($1::bigint[], m.id)`, ids)
	}
	for _, o := range occs {
		if len(sections) == 3 {
			break
		}
		// پربازدیدترین‌های همان مناسبت
		items, err := a.rowsJSON(ctx, `SELECT `+cardCols+` FROM media m LEFT JOIN artists a ON a.id=m.artist_id
WHERE m.status='published' AND ($2::text='' OR m.kind=$2) AND EXISTS (SELECT 1 FROM media_categories mc WHERE mc.media_id=m.id AND mc.category_id=$1)
AND NOT EXISTS (SELECT 1 FROM media_feedback f WHERE f.user_id=$3 AND f.media_id=m.id AND f.value<0)
ORDER BY m.views DESC, m.id DESC LIMIT $4`, o.id, kind, u, smartRow)
		if err != nil {
			return nil, err
		}
		if len(items) > 0 {
			for _, it := range items {
				if id, ok := it["id"].(int64); ok {
					used[id] = true
				}
			}
			sections = append(sections, smartSection{Title: o.name, Slug: o.slug, Items: items})
		}
	}
	forYou := []map[string]any{}
	if !occasionsOnly {
		items, err := take(func(*recCand) bool { return true })
		if err != nil {
			return nil, err
		}
		if items != nil {
			forYou = items
		}
	}
	active := []map[string]string{}
	for _, o := range occs {
		active = append(active, map[string]string{"slug": o.slug, "name": o.name})
	}
	return map[string]any{"active": active, "personalized": personalized, "sections": sections, "for_you": forYou}, nil
}

// SmartHome GET /api/smart (پیش‌فرض مهمان) و POST /api/smart (با سابقه بازدید همان مرورگر).
func (a *App) SmartHome(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Seen          map[string]int `json:"seen"`
		Kind          string         `json:"kind"`
		OccasionsOnly bool           `json:"occasions_only"`
	}
	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
		if !decode(r, &in) {
			httpErr(w, 400, "درخواست نامعتبر")
			return
		}
	} else {
		in.Kind, in.OccasionsOnly = r.URL.Query().Get("kind"), r.URL.Query().Get("occasions_only") == "1"
	}
	if in.Kind != "audio" && in.Kind != "video" {
		in.Kind = ""
	}
	build := func() (any, int) {
		out, err := a.smartSections(r.Context(), optUID(r), in.Seen, in.Kind, in.OccasionsOnly)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return out, 200
	}
	if r.Method == http.MethodGet && optUID(r) == 0 {
		a.cached(w, r, 300*time.Second, build)
		return
	}
	v, code := build()
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, code, v)
}
