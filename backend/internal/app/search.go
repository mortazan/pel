package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

// نسخه ساختار ایندکس؛ با تغییر آن، در اجرای بعدی ایندکس خودکار بازسازی می‌شود.
const searchSchemaVer = "5-year"

const (
	hlOpen  = "\ue000"
	hlClose = "\ue001"
)

var meiliLong = &http.Client{Timeout: 60 * time.Second}

var faNorm = strings.NewReplacer(
	"ي", "ی", "ى", "ی", "ك", "ک", "ۀ", "ه", "ة", "ه", "أ", "ا", "إ", "ا", "ٱ", "ا", "ؤ", "و",
	"\u200c", " ", "\u200f", " ", "\u200e", " ", "ـ", "",
	"٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4", "٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9",
	"۰", "0", "۱", "1", "۲", "2", "۳", "3", "۴", "4", "۵", "5", "۶", "6", "۷", "7", "۸", "8", "۹", "9",
	hlOpen, "", hlClose, "",
)

// normFA متن را برای جست‌وجو یکسان می‌کند: ی/ک عربی، اعراب، کشیده، نیم‌فاصله و ارقام.
func normFA(s string) string {
	s = faNorm.Replace(s)
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if (r >= 0x064B && r <= 0x065F) || r == 0x0670 || (r >= 0x06D6 && r <= 0x06ED) {
			continue
		}
		if unicode.IsPunct(r) && r != '-' {
			b.WriteRune(' ')
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func (a *App) meiliReq(ctx context.Context, cl *http.Client, method, path string, body any) (int, []byte, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return 0, nil, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, a.Cfg.MeiliURL+path, rd)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if a.Cfg.MeiliKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.MeiliKey)
	}
	resp, err := cl.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, b, nil
}

// SetupSearch ایندکس و تنظیمات را می‌سازد و در صورت تغییر نسخه، بازسازی ایندکس را آغاز می‌کند.
func (a *App) SetupSearch() {
	ctx := context.Background()
	for i := 0; i < 20; i++ { // Meilisearch ممکن است کمی دیرتر بالا بیاید
		if st, _, err := a.meiliReq(ctx, meiliClient, "GET", "/health", nil); err == nil && st == 200 {
			break
		}
		time.Sleep(3 * time.Second)
	}
	a.meiliReq(ctx, meiliLong, "POST", "/indexes", map[string]string{"uid": "media", "primaryKey": "id"})
	a.meiliReq(ctx, meiliLong, "PATCH", "/indexes/media/settings", map[string]any{
		"searchableAttributes": []string{"n_title", "n_artist", "n_poet", "n_hayat", "n_credits", "n_cats", "n_tags", "n_desc", "n_lyrics"},
		"filterableAttributes": []string{"kind", "artist_slugs", "poet_slugs", "hayat_slugs", "categories", "tags", "duration_sec", "published_ts", "has_lyrics", "year_sh"},
		"sortableAttributes":   []string{"views", "published_ts", "duration_sec"},
		"rankingRules":         []string{"words", "typo", "proximity", "attribute", "sort", "exactness", "views:desc"},
		"typoTolerance":        map[string]any{"enabled": true, "minWordSizeForTypos": map[string]int{"oneTypo": 4, "twoTypos": 8}},
		"pagination":           map[string]int{"maxTotalHits": 5000},
		"faceting":             map[string]int{"maxValuesPerFacet": 200},
	})
	a.applySynonyms(ctx)
	if v, _ := a.RDB.Get(ctx, "search:schema_version").Result(); v != searchSchemaVer {
		a.runReindex()
	}
}

// ---------- ساخت و ارسال سند ----------

var docFields = []string{"id", "slug", "title", "artist", "artist_slug", "kind", "cover_url", "duration_sec", "views", "published_ts", "categories", "poet", "poet_slug", "hayat", "hayat_slug", "has_lyrics", "tags"}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

// buildDocs اسناد آثار منتشرشده را با شرط داده‌شده می‌سازد (cond پس از «WHERE m.status='published' AND» می‌آید).
func (a *App) buildDocs(ctx context.Context, cond string, args ...any) ([]map[string]any, int64, error) {
	rows, err := a.DB.Query(ctx, `SELECT m.id,m.slug,m.title,COALESCE(m.description,''),m.kind,COALESCE(ar.name,''),COALESCE(ar.slug,''),COALESCE(m.cover_url,''),
COALESCE(m.duration_sec,0),COALESCE(m.views,0),EXTRACT(EPOCH FROM COALESCE(m.published_at,m.created_at))::bigint,
COALESCE((SELECT array_agg(c.slug) FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id),'{}'),
COALESCE((SELECT string_agg(c.name,' ') FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id),''),
COALESCE((SELECT string_agg(cr.role||' '||cr.name,' ') FROM media_credits cr WHERE cr.media_id=m.id),''),
left(COALESCE(l.plain,''),12000),COALESCE(po.name,l.poet,''),COALESCE(po.slug,''),COALESCE(hy.name,''),COALESCE(hy.slug,''),
COALESCE((SELECT array_agg(t.slug) FROM media_tags mt JOIN tags t ON t.id=mt.tag_id WHERE mt.media_id=m.id),'{}'),
COALESCE((SELECT string_agg(t.name||' '||array_to_string(t.aliases,' '),' ') FROM media_tags mt JOIN tags t ON t.id=mt.tag_id WHERE mt.media_id=m.id),''),
COALESCE((SELECT array_agg(x.slug) FROM media_artists z JOIN artists x ON x.id=z.artist_id WHERE z.media_id=m.id),'{}'),
COALESCE((SELECT string_agg(x.name,' ') FROM media_artists z JOIN artists x ON x.id=z.artist_id WHERE z.media_id=m.id),''),
COALESCE((SELECT array_agg(x.slug) FROM media_poets z JOIN poets x ON x.id=z.poet_id WHERE z.media_id=m.id),'{}'),
COALESCE((SELECT string_agg(x.name,' ') FROM media_poets z JOIN poets x ON x.id=z.poet_id WHERE z.media_id=m.id),''),
COALESCE((SELECT array_agg(x.slug) FROM media_hayats z JOIN hayats x ON x.id=z.hayat_id WHERE z.media_id=m.id),'{}'),
COALESCE((SELECT string_agg(x.name,' ') FROM media_hayats z JOIN hayats x ON x.id=z.hayat_id WHERE z.media_id=m.id),''),
`+yearShSQL+`
FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id LEFT JOIN lyrics l ON l.media_id=m.id
LEFT JOIN poets po ON po.id=l.poet_id LEFT JOIN hayats hy ON hy.id=m.hayat_id
WHERE m.status='published' AND `+cond, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	docs := []map[string]any{}
	var last int64
	for rows.Next() {
		var id, views, ts int64
		var dur int
		var slug, title, desc, kind, artist, artistSlug, cover, catNames, credits, lyrics, poet, poetSlug, hayat, hayatSlug, tagNames string
		var cats, tagSlugs, artistSlugs, poetSlugs, hayatSlugs []string
		var artistNames, poetNames, hayatNames string
		var yearSh int
		if err := rows.Scan(&id, &slug, &title, &desc, &kind, &artist, &artistSlug, &cover, &dur, &views, &ts, &cats, &catNames, &credits, &lyrics, &poet, &poetSlug, &hayat, &hayatSlug, &tagSlugs, &tagNames, &artistSlugs, &artistNames, &poetSlugs, &poetNames, &hayatSlugs, &hayatNames, &yearSh); err != nil {
			return nil, 0, err
		}
		if cats == nil {
			cats = []string{}
		}
		if tagSlugs == nil {
			tagSlugs = []string{}
		}
		docs = append(docs, map[string]any{
			"id": id, "slug": slug, "title": title, "artist": artist, "artist_slug": artistSlug, "kind": kind, "cover_url": cover,
			"duration_sec": dur, "views": views, "published_ts": ts, "categories": cats, "poet": poet, "poet_slug": poetSlug, "hayat": hayat, "hayat_slug": hayatSlug, "has_lyrics": strings.TrimSpace(lyrics) != "", "tags": tagSlugs, "n_tags": normFA(tagNames),
			"artist_slugs": artistSlugs, "poet_slugs": poetSlugs, "hayat_slugs": hayatSlugs, "year_sh": yearSh,
			"n_title": normFA(title), "n_artist": normFA(artistNames), "n_poet": normFA(poetNames + " " + poet), "n_hayat": normFA(hayatNames), "n_credits": normFA(credits), "n_cats": normFA(catNames),
			"n_desc": normFA(clip(desc, 600)), "n_lyrics": normFA(lyrics),
		})
		last = id
	}
	return docs, last, rows.Err()
}

func (a *App) pushDocs(ctx context.Context, docs []map[string]any) error {
	st, b, err := a.meiliReq(ctx, meiliLong, "POST", "/indexes/media/documents", docs)
	if err != nil {
		return err
	}
	if st >= 300 {
		return fmt.Errorf("meili %d: %s", st, clip(string(b), 200))
	}
	return nil
}

// indexOne یک اثر را دوباره ایندکس می‌کند؛ اگر منتشر نشده باشد از ایندکس حذفش می‌کند.
func (a *App) indexOne(id int64) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	docs, _, err := a.buildDocs(ctx, "m.id=$1", id)
	if err != nil {
		return
	}
	if len(docs) == 0 {
		a.meiliReq(ctx, meiliLong, "DELETE", fmt.Sprintf("/indexes/media/documents/%d", id), nil)
		return
	}
	a.pushDocs(ctx, docs)
}

// reindexWhere آثار منتشرشده‌ای را که شرط دارند (مثلاً همه آثار یک مداح) دسته‌ای دوباره ایندکس می‌کند.
func (a *App) reindexWhere(cond string, args ...any) {
	ctx := context.Background()
	var last int64
	for {
		docs, nl, err := a.buildDocs(ctx, "("+cond+") AND m.id > $"+strconv.Itoa(len(args)+1)+" ORDER BY m.id LIMIT 500", append(append([]any{}, args...), last)...)
		if err != nil || len(docs) == 0 || a.pushDocs(ctx, docs) != nil {
			return
		}
		last = nl
	}
}

type statusRec struct {
	http.ResponseWriter
	code int
}

func (s *statusRec) WriteHeader(c int) { s.code = c; s.ResponseWriter.WriteHeader(c) }

// ReindexAfter پس از موفقیت درخواست‌های ویرایش، همان اثر را دوباره ایندکس می‌کند.
func (a *App) ReindexAfter(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rec := &statusRec{ResponseWriter: w, code: 200}
		next(rec, r)
		if rec.code < 300 {
			if id := pid(r, "id"); id > 0 {
				go a.indexOne(id)
			}
		}
	}
}

// ReindexAfterDebounced مثل ReindexAfter است، ولی ایندکس هر اثر را تا ۸ ثانیه بعد از آخرین ذخیره نگه می‌دارد
// و ذخیره‌های پیاپی (مثل ذخیره خودکار هنگام ثبت زمان مصرع‌ها) را در یک ایندکس جمع می‌کند.
// قبلاً هر ذخیره یک ایندکس جدا در Meilisearch می‌ساخت و روی سرور کم‌حافظه فشار زیادی می‌آورد.
var (
	idxMu     sync.Mutex
	idxTimers = map[int64]*time.Timer{}
)

func (a *App) ReindexAfterDebounced(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rec := &statusRec{ResponseWriter: w, code: 200}
		next(rec, r)
		if rec.code >= 300 {
			return
		}
		id := pid(r, "id")
		if id <= 0 {
			return
		}
		idxMu.Lock()
		defer idxMu.Unlock()
		if t, ok := idxTimers[id]; ok {
			t.Reset(8 * time.Second)
			return
		}
		idxTimers[id] = time.AfterFunc(8*time.Second, func() {
			idxMu.Lock()
			delete(idxTimers, id)
			idxMu.Unlock()
			a.indexOne(id)
		})
	}
}

func (a *App) runReindex() {
	ctx := context.Background()
	if ok, _ := a.RDB.SetNX(ctx, "search:reindex:lock", "1", 6*time.Hour).Result(); !ok {
		return
	}
	defer a.RDB.Del(ctx, "search:reindex:lock")
	st := func(m map[string]any) { a.RDB.HSet(ctx, "search:reindex", m) }
	var total int64
	a.DB.QueryRow(ctx, `SELECT count(*) FROM media WHERE status='published'`).Scan(&total)
	st(map[string]any{"state": "running", "total": total, "done": 0, "started": time.Now().Unix(), "error": ""})
	var last, done int64
	for {
		docs, nl, err := a.buildDocs(ctx, "m.id > $1 ORDER BY m.id LIMIT 500", last)
		if err == nil && len(docs) > 0 {
			err = a.pushDocs(ctx, docs)
		}
		if err != nil {
			st(map[string]any{"state": "failed", "error": err.Error()})
			return
		}
		if len(docs) == 0 {
			break
		}
		last = nl
		done += int64(len(docs))
		st(map[string]any{"done": done})
	}
	a.RDB.Set(ctx, "search:schema_version", searchSchemaVer, 0)
	st(map[string]any{"state": "done", "finished": time.Now().Unix()})
}

// ---------- جست‌وجو ----------

var slugRe = regexp.MustCompile(`^[\p{L}\p{N}_-]{1,80}$`)

func listParam(v string) []string {
	out := []string{}
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); slugRe.MatchString(p) && len(out) < 10 {
			out = append(out, p)
		}
	}
	return out
}

func intParam(v string, def, lo, hi int) int {
	n, err := strconv.Atoi(v)
	if err != nil || n < lo || n > hi {
		return def
	}
	return n
}

type searchParams struct {
	Q, Kind, Sort, Period   string
	Artists, Cats, Tags     []string
	Poets, Hayats           []string
	Lyrics                  bool
	DMin, DMax, Page, Limit int
	Year                    int
}

func parseSearch(qv url.Values) searchParams {
	raw := strings.TrimSpace(qv.Get("q"))
	p := searchParams{
		Q: normFA(clip(raw, 100)), Sort: qv.Get("sort"), Period: qv.Get("period"),
		Artists: listParam(qv.Get("artist")), Cats: listParam(qv.Get("category")), Tags: listParam(qv.Get("tag")),
		Poets: listParam(qv.Get("poet")), Hayats: listParam(qv.Get("hayat")), Lyrics: qv.Get("lyrics") == "1",
		DMin: intParam(qv.Get("dmin"), 0, 0, 86400), DMax: intParam(qv.Get("dmax"), 0, 0, 86400),
		Page: intParam(qv.Get("page"), 1, 1, 200), Limit: intParam(qv.Get("limit"), 24, 1, 48),
	}
	if k := qv.Get("kind"); k == "audio" || k == "video" {
		p.Kind = k
	}
	if y := intParam(qv.Get("year"), 0, 1250, 1600); y > 0 {
		p.Year = y
	}
	return p
}

func (p searchParams) hasFilter() bool {
	return p.Kind != "" || len(p.Artists) > 0 || len(p.Cats) > 0 || len(p.Tags) > 0 || len(p.Poets) > 0 || len(p.Hayats) > 0 || p.Lyrics || p.DMin > 0 || p.DMax > 0 || p.Period != "" || p.Year > 0
}

func periodStart(period string) int64 {
	d := map[string]time.Duration{"week": 7 * 24 * time.Hour, "month": 30 * 24 * time.Hour, "year": 365 * 24 * time.Hour}[period]
	if d == 0 {
		return 0
	}
	return time.Now().Add(-d).Unix()
}

func (p searchParams) meiliFilter() []any {
	f := []any{}
	if p.Kind != "" {
		f = append(f, fmt.Sprintf(`kind = "%s"`, p.Kind))
	}
	group := func(attr string, vals []string) {
		if len(vals) == 0 {
			return
		}
		g := []string{}
		for _, v := range vals {
			g = append(g, fmt.Sprintf(`%s = "%s"`, attr, v))
		}
		f = append(f, g)
	}
	group("artist_slugs", p.Artists)
	group("categories", p.Cats)
	for _, t := range p.Tags { // تگ‌ها با هم «و» می‌شوند: نتیجه باید همه تگ‌های انتخابی را داشته باشد
		f = append(f, fmt.Sprintf(`tags = "%s"`, t))
	}
	group("poet_slugs", p.Poets)
	group("hayat_slugs", p.Hayats)
	if p.Lyrics {
		f = append(f, "has_lyrics = true")
	}
	if p.DMin > 0 {
		f = append(f, fmt.Sprintf("duration_sec >= %d", p.DMin))
	}
	if p.DMax > 0 {
		f = append(f, fmt.Sprintf("duration_sec <= %d", p.DMax))
	}
	if ts := periodStart(p.Period); ts > 0 {
		f = append(f, fmt.Sprintf("published_ts >= %d", ts))
	}
	if p.Year > 0 {
		f = append(f, fmt.Sprintf("year_sh = %d", p.Year))
	}
	return f
}

func (p searchParams) meiliSort() []string {
	switch p.Sort {
	case "newest":
		return []string{"published_ts:desc"}
	case "popular":
		return []string{"views:desc"}
	case "longest":
		return []string{"duration_sec:desc"}
	case "shortest":
		return []string{"duration_sec:asc"}
	}
	return nil
}

func (a *App) Search(w http.ResponseWriter, r *http.Request) {
	if !internalCall(r) && !a.rateLimit(r.Context(), "search:"+clientIP(r), 120, time.Minute) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید")
		return
	}
	p := parseSearch(r.URL.Query())
	req := map[string]any{
		"q": p.Q, "page": p.Page, "hitsPerPage": p.Limit,
		"facets":               []string{"kind", "categories", "tags", "artist_slugs", "poet_slugs", "hayat_slugs", "year_sh"},
		"attributesToRetrieve": append(append([]string{}, docFields...), "n_lyrics"),
	}
	if f := p.meiliFilter(); len(f) > 0 {
		req["filter"] = f
	}
	if s := p.meiliSort(); s != nil {
		req["sort"] = s
	}
	if p.Q != "" {
		req["attributesToCrop"] = []string{"n_lyrics"}
		req["attributesToHighlight"] = []string{"n_lyrics"}
		req["cropLength"] = 22
		req["cropMarker"] = "…"
		req["highlightPreTag"] = hlOpen
		req["highlightPostTag"] = hlClose
	}
	st, b, err := a.meiliReq(r.Context(), meiliClient, "POST", "/indexes/media/search", req)
	if err != nil || st != 200 {
		a.searchFallback(w, r, p)
		return
	}
	var res struct {
		Hits              []map[string]any          `json:"hits"`
		TotalHits         int                       `json:"totalHits"`
		TotalPages        int                       `json:"totalPages"`
		Page              int                       `json:"page"`
		FacetDistribution map[string]map[string]int `json:"facetDistribution"`
	}
	if json.Unmarshal(b, &res) != nil {
		a.searchFallback(w, r, p)
		return
	}
	hits := make([]map[string]any, 0, len(res.Hits))
	for _, h := range res.Hits {
		snippet := ""
		if f, ok := h["_formatted"].(map[string]any); ok {
			if s, _ := f["n_lyrics"].(string); strings.Contains(s, hlOpen) {
				snippet = s
			}
		}
		for k := range h {
			if k == "_formatted" || strings.HasPrefix(k, "n_") {
				delete(h, k)
			}
		}
		if snippet != "" {
			h["snippet"] = snippet
		}
		hits = append(hits, h)
	}
	a.addVerses(r.Context(), hits, p.Q)
	if res.FacetDistribution == nil {
		res.FacetDistribution = map[string]map[string]int{}
	}
	go a.logQuery(p, res.TotalHits)
	// نام کلیدهای پاسخ برای رابط کاربری ثابت می‌ماند
	for _, k := range []string{"artist", "poet", "hayat"} {
		if v, ok := res.FacetDistribution[k+"_slugs"]; ok {
			res.FacetDistribution[k+"_slug"] = v
			delete(res.FacetDistribution, k+"_slugs")
		}
	}
	w.Header().Set("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60")
	writeJSON(w, 200, map[string]any{
		"q": p.Q, "total": res.TotalHits, "page": res.Page, "pages": res.TotalPages, "hits": hits, "facets": res.FacetDistribution, "degraded": false,
	})
}

// searchFallback وقتی Meilisearch در دسترس نیست، جست‌وجوی ساده عنوان و مداح را از PostgreSQL انجام می‌دهد.
func (a *App) searchFallback(w http.ResponseWriter, r *http.Request, p searchParams) {
	sql := `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,COALESCE(m.views,0) AS views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug FROM media m LEFT JOIN artists ar ON ar.id=m.artist_id
LEFT JOIN lyrics fl ON fl.media_id=m.id LEFT JOIN poets fp ON fp.id=fl.poet_id LEFT JOIN hayats fh ON fh.id=m.hayat_id WHERE m.status='published'`
	args := []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		sql += fmt.Sprintf(" AND "+cond, len(args))
	}
	if p.Q != "" {
		add("(m.title ILIKE $%d OR ar.name ILIKE $%[1]d)", "%"+strings.ReplaceAll(strings.ReplaceAll(p.Q, "%", ""), "_", "")+"%")
	}
	if p.Kind != "" {
		add("m.kind=$%d", p.Kind)
	}
	if len(p.Artists) > 0 {
		add("EXISTS (SELECT 1 FROM media_artists z JOIN artists x ON x.id=z.artist_id WHERE z.media_id=m.id AND x.slug = ANY($%d))", p.Artists)
	}
	if len(p.Poets) > 0 {
		add("EXISTS (SELECT 1 FROM media_poets z JOIN poets x ON x.id=z.poet_id WHERE z.media_id=m.id AND x.slug = ANY($%d))", p.Poets)
	}
	if len(p.Hayats) > 0 {
		add("EXISTS (SELECT 1 FROM media_hayats z JOIN hayats x ON x.id=z.hayat_id WHERE z.media_id=m.id AND x.slug = ANY($%d))", p.Hayats)
	}
	if len(p.Cats) > 0 {
		add("EXISTS (SELECT 1 FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=m.id AND c.slug = ANY($%d))", p.Cats)
	}
	for _, t := range p.Tags {
		add("EXISTS (SELECT 1 FROM media_tags mt JOIN tags tg ON tg.id=mt.tag_id WHERE mt.media_id=m.id AND tg.slug = $%d)", t)
	}
	if p.Lyrics {
		sql += " AND EXISTS (SELECT 1 FROM lyrics l WHERE l.media_id=m.id AND l.plain<>'')"
	}
	if p.DMin > 0 {
		add("m.duration_sec >= $%d", p.DMin)
	}
	if p.DMax > 0 {
		add("m.duration_sec <= $%d", p.DMax)
	}
	if ts := periodStart(p.Period); ts > 0 {
		add("COALESCE(m.published_at,m.created_at) >= to_timestamp($%d)", ts)
	}
	if p.Year > 0 {
		add(yearShSQL+" = $%d", p.Year)
	}
	order := map[string]string{"newest": "m.id DESC", "longest": "m.duration_sec DESC NULLS LAST", "shortest": "m.duration_sec ASC NULLS LAST"}[p.Sort]
	if order == "" {
		order = "m.views DESC, m.id DESC"
	}
	args = append(args, p.Limit+1, (p.Page-1)*p.Limit)
	sql += fmt.Sprintf(" ORDER BY %s LIMIT $%d OFFSET $%d", order, len(args)-1, len(args))
	rows, err := a.rowsJSON(r.Context(), sql, args...)
	if err != nil {
		httpErr(w, 502, "جست‌وجو در دسترس نیست")
		return
	}
	more := len(rows) > p.Limit
	if more {
		rows = rows[:p.Limit]
	}
	pages := p.Page
	if more {
		pages++
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{
		"q": p.Q, "total": (p.Page-1)*p.Limit + len(rows), "page": p.Page, "pages": pages, "hits": rows,
		"facets": map[string]map[string]int{}, "degraded": true,
	})
}

func (a *App) logQuery(p searchParams, total int) {
	n := utf8.RuneCountInString(p.Q)
	if p.Q == "" || p.Page > 1 || n < 2 || n > 60 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	pipe := a.RDB.Pipeline()
	pipe.ZIncrBy(ctx, "search:top", 1, p.Q)
	if total == 0 {
		pipe.ZIncrBy(ctx, "search:zero", 1, p.Q)
	}
	if rand.Intn(200) == 0 {
		pipe.ZRemRangeByRank(ctx, "search:top", 0, -5001)
		pipe.ZRemRangeByRank(ctx, "search:zero", 0, -5001)
	}
	pipe.Exec(ctx)
}

// Suggest پیشنهاد هنگام تایپ: آثار، مداحان و دسته‌ها.
func (a *App) Suggest(w http.ResponseWriter, r *http.Request) {
	if !a.rateLimit(r.Context(), "suggest:"+clientIP(r), 240, time.Minute) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است")
		return
	}
	raw := strings.TrimSpace(clip(r.URL.Query().Get("q"), 60))
	a.cached(w, r, 30*time.Second, func() (any, int) {
		out := map[string]any{"media": []any{}, "artists": []any{}, "categories": []any{}, "tags": []any{}}
		if utf8.RuneCountInString(raw) < 2 {
			return out, 200
		}
		st, b, err := a.meiliReq(r.Context(), meiliClient, "POST", "/indexes/media/search", map[string]any{
			"q": normFA(raw), "limit": 6, "attributesToRetrieve": []string{"id", "slug", "title", "artist", "kind", "cover_url"},
		})
		if err == nil && st == 200 {
			var res struct {
				Hits []map[string]any `json:"hits"`
			}
			if json.Unmarshal(b, &res) == nil && res.Hits != nil {
				out["media"] = res.Hits
			}
		}
		like := "%" + strings.NewReplacer("%", "", "_", "").Replace(raw) + "%"
		if rows, err := a.rowsJSON(r.Context(), `SELECT slug,name FROM artists WHERE name ILIKE $1 ORDER BY name LIMIT 3`, like); err == nil {
			out["artists"] = rows
		}
		if rows, err := a.rowsJSON(r.Context(), `SELECT slug,name,kind FROM categories WHERE name ILIKE $1 ORDER BY name LIMIT 3`, like); err == nil {
			out["categories"] = rows
		}
		if rows, err := a.rowsJSON(r.Context(), `SELECT t.slug,t.name FROM tags t WHERE (t.name ILIKE $1 OR EXISTS (SELECT 1 FROM unnest(t.aliases) al WHERE al ILIKE $1)) AND EXISTS (SELECT 1 FROM media_tags mt WHERE mt.tag_id=t.id) ORDER BY t.featured DESC,t.name LIMIT 4`, like); err == nil {
			out["tags"] = rows
		}
		return out, 200
	})
}

// Popular پرجست‌وجوترین عبارات (برای نمایش در جعبه جست‌وجوی خالی).
func (a *App) Popular(w http.ResponseWriter, r *http.Request) {
	a.cached(w, r, 300*time.Second, func() (any, int) {
		zero, _ := a.RDB.ZRange(r.Context(), "search:zero", 0, -1).Result()
		bad := map[string]bool{}
		for _, z := range zero {
			bad[z] = true
		}
		top, _ := a.RDB.ZRevRange(r.Context(), "search:top", 0, 40).Result()
		out := []string{}
		for _, t := range top {
			if !bad[t] && len(out) < 10 {
				out = append(out, t)
			}
		}
		return out, 200
	})
}

// ---------- مدیریت ----------

func (a *App) zlist(ctx context.Context, key string) []map[string]any {
	zs, _ := a.RDB.ZRevRangeWithScores(ctx, key, 0, 49).Result()
	out := make([]map[string]any, 0, len(zs))
	for _, z := range zs {
		out = append(out, map[string]any{"q": z.Member, "n": int64(z.Score)})
	}
	return out
}

func (a *App) SearchStats(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"top": a.zlist(r.Context(), "search:top"), "zero": a.zlist(r.Context(), "search:zero")})
}

func (a *App) SearchStatsReset(w http.ResponseWriter, r *http.Request) {
	a.RDB.Del(r.Context(), "search:top", "search:zero")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) ReindexStart(w http.ResponseWriter, r *http.Request) {
	if n, _ := a.RDB.Exists(r.Context(), "search:reindex:lock").Result(); n > 0 {
		httpErr(w, 409, "بازسازی ایندکس در حال انجام است")
		return
	}
	go a.runReindex()
	writeJSON(w, 202, map[string]bool{"started": true})
}

func (a *App) ReindexStatus(w http.ResponseWriter, r *http.Request) {
	m, _ := a.RDB.HGetAll(r.Context(), "search:reindex").Result()
	out := map[string]any{"state": "idle"}
	for k, v := range m {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			out[k] = n
		} else {
			out[k] = v
		}
	}
	var docs struct {
		Number int `json:"numberOfDocuments"`
	}
	if st, b, err := a.meiliReq(r.Context(), meiliClient, "GET", "/indexes/media/stats", nil); err == nil && st == 200 {
		json.Unmarshal(b, &docs)
		out["indexed"] = docs.Number
	}
	writeJSON(w, 200, out)
}

func (a *App) applySynonyms(ctx context.Context) {
	raw, err := a.RDB.Get(ctx, "search:syn_groups").Result()
	if err != nil {
		return
	}
	var groups [][]string
	if json.Unmarshal([]byte(raw), &groups) != nil {
		return
	}
	syn := map[string][]string{}
	for _, g := range groups {
		norm := []string{}
		for _, t := range g {
			if n := normFA(t); n != "" {
				norm = append(norm, n)
			}
		}
		for i, t := range norm {
			for j, o := range norm {
				if i != j {
					syn[t] = append(syn[t], o)
				}
			}
		}
	}
	a.meiliReq(ctx, meiliLong, "PUT", "/indexes/media/settings/synonyms", syn)
}

func (a *App) SynonymsGet(w http.ResponseWriter, r *http.Request) {
	groups := [][]string{}
	if raw, err := a.RDB.Get(r.Context(), "search:syn_groups").Result(); err == nil {
		json.Unmarshal([]byte(raw), &groups)
	}
	writeJSON(w, 200, map[string]any{"groups": groups})
}

func (a *App) SynonymsPut(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Groups [][]string `json:"groups"`
	}
	if !decode(r, &in) || len(in.Groups) > 200 {
		httpErr(w, 400, "حداکثر ۲۰۰ گروه مجاز است")
		return
	}
	clean := [][]string{}
	for _, g := range in.Groups {
		row := []string{}
		for _, t := range g {
			if t = strings.TrimSpace(clip(t, 60)); t != "" && len(row) < 12 {
				row = append(row, t)
			}
		}
		if len(row) >= 2 {
			clean = append(clean, row)
		}
	}
	b, _ := json.Marshal(clean)
	a.RDB.Set(r.Context(), "search:syn_groups", string(b), 0)
	a.applySynonyms(r.Context())
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]any{"groups": clean})
}
