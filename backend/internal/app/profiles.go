package app

// صفحه اختصاصی مداح، سخنران، شاعر و هیئت: مدیر سایت آن را فعال می‌کند و
// بیوگرافی، کاور، نقل‌قول، مشخصات، گاه‌شمار زندگی، گالری و پیوندها را می‌نویسد.

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

const Schema25 = `
CREATE TABLE IF NOT EXISTS profile_pages (
  owner_type TEXT NOT NULL CHECK (owner_type IN ('artist','poet','hayat')),
  owner_id   BIGINT NOT NULL,
  enabled    BOOLEAN NOT NULL DEFAULT false,
  headline   TEXT NOT NULL DEFAULT '',
  intro      TEXT NOT NULL DEFAULT '',
  bio        TEXT NOT NULL DEFAULT '',
  cover_url  TEXT NOT NULL DEFAULT '',
  photo_url  TEXT NOT NULL DEFAULT '',
  quote      TEXT NOT NULL DEFAULT '',
  quote_by   TEXT NOT NULL DEFAULT '',
  accent     TEXT NOT NULL DEFAULT 'gold',
  facts      JSONB NOT NULL DEFAULT '[]',
  timeline   JSONB NOT NULL DEFAULT '[]',
  gallery    JSONB NOT NULL DEFAULT '[]',
  links      JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_type, owner_id)
);
CREATE INDEX IF NOT EXISTS ix_profile_pages_on ON profile_pages (owner_type, owner_id) WHERE enabled;
`

type kv struct {
	K string `json:"k"`
	V string `json:"v"`
}
type tl struct {
	Year string `json:"year"`
	Text string `json:"text"`
}
type plink struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

type profileIn struct {
	Enabled  bool     `json:"enabled"`
	Headline string   `json:"headline"`
	Intro    string   `json:"intro"`
	Bio      string   `json:"bio"`
	CoverURL string   `json:"cover_url"`
	PhotoURL string   `json:"photo_url"`
	Quote    string   `json:"quote"`
	QuoteBy  string   `json:"quote_by"`
	Accent   string   `json:"accent"`
	Facts    []kv     `json:"facts"`
	Timeline []tl     `json:"timeline"`
	Gallery  []string `json:"gallery"`
	Links    []plink  `json:"links"`
}

var profileAccents = map[string]bool{"gold": true, "teal": true, "crimson": true, "indigo": true, "emerald": true, "violet": true}

// جدول و ستون‌های هر نوع صاحب صفحه
var profileOwners = map[string]struct{ Table, Join, Col string }{
	"artist": {"artists", "media_artists", "artist_id"},
	"poet":   {"poets", "media_poets", "poet_id"},
	"hayat":  {"hayats", "media_hayats", "hayat_id"},
}

func cut(s string, n int) string { return clip(strings.TrimSpace(s), n) }

func (p *profileIn) clean() bool {
	p.Headline, p.Intro, p.Bio = cut(p.Headline, 120), cut(p.Intro, 600), cut(p.Bio, 20000)
	p.Quote, p.QuoteBy = cut(p.Quote, 400), cut(p.QuoteBy, 80)
	p.CoverURL, p.PhotoURL = strings.TrimSpace(p.CoverURL), strings.TrimSpace(p.PhotoURL)
	if (p.CoverURL != "" && !safeLink(p.CoverURL)) || (p.PhotoURL != "" && !safeLink(p.PhotoURL)) {
		return false
	}
	if !profileAccents[p.Accent] {
		p.Accent = "gold"
	}
	facts := []kv{}
	for _, f := range p.Facts {
		if f.K, f.V = cut(f.K, 40), cut(f.V, 160); f.K != "" && f.V != "" && len(facts) < 12 {
			facts = append(facts, f)
		}
	}
	p.Facts = facts
	tls := []tl{}
	for _, t := range p.Timeline {
		if t.Year, t.Text = cut(t.Year, 24), cut(t.Text, 400); t.Text != "" && len(tls) < 40 {
			tls = append(tls, t)
		}
	}
	p.Timeline = tls
	gal := []string{}
	for _, g := range p.Gallery {
		if g = strings.TrimSpace(g); g != "" && safeLink(g) && len(gal) < 24 {
			gal = append(gal, g)
		}
	}
	p.Gallery = gal
	links := []plink{}
	for _, l := range p.Links {
		l.Label, l.URL = cut(l.Label, 40), strings.TrimSpace(l.URL)
		if l.URL == "" {
			continue
		}
		if !(strings.HasPrefix(l.URL, "https://") || strings.HasPrefix(l.URL, "http://")) || utf8.RuneCountInString(l.URL) > 500 {
			return false
		}
		if l.Label == "" {
			l.Label = "پیوند"
		}
		if len(links) < 12 {
			links = append(links, l)
		}
	}
	p.Links = links
	return true
}

func ownerType(r *http.Request) (string, bool) {
	t := chi.URLParam(r, "type")
	_, ok := profileOwners[t]
	return t, ok
}

// PageProfileGet صفحه اختصاصی فعال را با مشخصات صاحب صفحه و آثار برگزیده برمی‌گرداند.
func (a *App) PageProfileGet(w http.ResponseWriter, r *http.Request) {
	t, ok := ownerType(r)
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	slug := chi.URLParam(r, "slug")
	o := profileOwners[t]
	a.cached(w, r, 120*time.Second, func() (any, int) {
		ctx := r.Context()
		extra := map[string]string{
			"artist": `t0.role,'' AS city,'' AS era,0 AS born_year,0 AS died_year,COALESCE(t0.bio,'') AS short_bio`,
			"poet":   `'' AS role,'' AS city,COALESCE(t0.era,'') AS era,COALESCE(t0.born_year,0) AS born_year,COALESCE(t0.died_year,0) AS died_year,COALESCE(t0.bio,'') AS short_bio`,
			"hayat":  `'' AS role,COALESCE(t0.city,'') AS city,'' AS era,0 AS born_year,0 AS died_year,COALESCE(t0.description,'') AS short_bio`,
		}[t]
		rows, err := a.rowsJSON(ctx, `SELECT t0.id,t0.slug,t0.name,COALESCE(t0.avatar_url,'') AS avatar_url,`+extra+`,
p.headline,p.intro,p.bio,p.cover_url,p.photo_url,p.quote,p.quote_by,p.accent,p.facts,p.timeline,p.gallery,p.links,p.updated_at,
(SELECT count(*) FROM `+o.Join+` x JOIN media m ON m.id=x.media_id WHERE x.`+o.Col+`=t0.id AND m.status='published') AS works,
(SELECT COALESCE(sum(m.views),0) FROM `+o.Join+` x JOIN media m ON m.id=x.media_id WHERE x.`+o.Col+`=t0.id AND m.status='published') AS views,
(SELECT count(*) FROM follows f WHERE f.target_type=$2 AND f.target_id=t0.id) AS followers,
(SELECT min(`+yearShSQL+`) FROM `+o.Join+` x JOIN media m ON m.id=x.media_id WHERE x.`+o.Col+`=t0.id AND m.status='published') AS first_year
FROM `+o.Table+` t0 JOIN profile_pages p ON p.owner_type=$2 AND p.owner_id=t0.id AND p.enabled WHERE t0.slug=$1`, slug, t)
		if err != nil || len(rows) == 0 {
			return map[string]string{"error": "یافت نشد"}, 404
		}
		id, _ := rows[0]["id"].(int64)
		top, _ := a.rowsJSON(ctx, `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug FROM `+o.Join+` x JOIN media m ON m.id=x.media_id LEFT JOIN artists ar ON ar.id=m.artist_id
WHERE x.`+o.Col+`=$1 AND m.status='published' ORDER BY m.views DESC, m.id DESC LIMIT 8`, id)
		latest, _ := a.rowsJSON(ctx, `SELECT m.id,m.slug,m.title,m.kind,COALESCE(m.cover_url,'') AS cover_url,COALESCE(m.duration_sec,0) AS duration_sec,m.views,
COALESCE(ar.name,'') AS artist,COALESCE(ar.slug,'') AS artist_slug FROM `+o.Join+` x JOIN media m ON m.id=x.media_id LEFT JOIN artists ar ON ar.id=m.artist_id
WHERE x.`+o.Col+`=$1 AND m.status='published' ORDER BY m.id DESC LIMIT 8`, id)
		return map[string]any{"type": t, "owner": rows[0], "top": top, "latest": latest}, 200
	})
}

// PageProfileHas فقط می‌گوید صفحه اختصاصی فعال دارد یا نه (برای کلید «صفحه اختصاصی»).
func (a *App) PageProfileHas(w http.ResponseWriter, r *http.Request) {
	t, ok := ownerType(r)
	if !ok {
		writeJSON(w, 200, map[string]bool{"enabled": false})
		return
	}
	o := profileOwners[t]
	slug := chi.URLParam(r, "slug")
	a.cached(w, r, 120*time.Second, func() (any, int) {
		var on bool
		a.DB.QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM `+o.Table+` t0 JOIN profile_pages p ON p.owner_type=$2 AND p.owner_id=t0.id AND p.enabled WHERE t0.slug=$1)`, slug, t).Scan(&on)
		return map[string]bool{"enabled": on}, 200
	})
}

// AdminProfiles فهرست همه صاحبان صفحه با وضعیت صفحه اختصاصی.
func (a *App) AdminProfiles(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.respondRows(w, r, `SELECT * FROM (
SELECT 'artist' AS type,t.id,t.slug,t.name,t.role,COALESCE(t.avatar_url,'') AS avatar_url FROM artists t
UNION ALL SELECT 'poet',t.id,t.slug,t.name,'poet',COALESCE(t.avatar_url,'') FROM poets t
UNION ALL SELECT 'hayat',t.id,t.slug,t.name,'hayat',COALESCE(t.avatar_url,'') FROM hayats t) o
LEFT JOIN LATERAL (SELECT p.enabled,p.headline,p.updated_at,length(p.bio) AS bio_len,jsonb_array_length(p.gallery) AS photos FROM profile_pages p WHERE p.owner_type=o.type AND p.owner_id=o.id) pp ON true
ORDER BY (pp.enabled IS TRUE) DESC,(pp.updated_at IS NOT NULL) DESC,o.name`)
}

func (a *App) AdminProfileGet(w http.ResponseWriter, r *http.Request) {
	t, ok := ownerType(r)
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	o := profileOwners[t]
	w.Header().Set("Cache-Control", "no-store")
	rows, err := a.rowsJSON(r.Context(), `SELECT t0.id,t0.slug,t0.name,COALESCE(t0.avatar_url,'') AS avatar_url,
COALESCE(p.enabled,false) AS enabled,COALESCE(p.headline,'') AS headline,COALESCE(p.intro,'') AS intro,COALESCE(p.bio,'') AS bio,
COALESCE(p.cover_url,'') AS cover_url,COALESCE(p.photo_url,'') AS photo_url,COALESCE(p.quote,'') AS quote,COALESCE(p.quote_by,'') AS quote_by,
COALESCE(p.accent,'gold') AS accent,COALESCE(p.facts,'[]') AS facts,COALESCE(p.timeline,'[]') AS timeline,COALESCE(p.gallery,'[]') AS gallery,
COALESCE(p.links,'[]') AS links,p.updated_at
FROM `+o.Table+` t0 LEFT JOIN profile_pages p ON p.owner_type=$2 AND p.owner_id=t0.id WHERE t0.id=$1`, pid(r, "id"), t)
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	if t == "artist" {
		var role string
		a.DB.QueryRow(r.Context(), `SELECT role FROM artists WHERE id=$1`, pid(r, "id")).Scan(&role)
		rows[0]["role"] = role
	}
	writeJSON(w, 200, rows[0])
}

func (a *App) AdminProfileSave(w http.ResponseWriter, r *http.Request) {
	t, ok := ownerType(r)
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	var in profileIn
	if !decode(r, &in) || !in.clean() {
		httpErr(w, 400, "اطلاعات نامعتبر است؛ نشانی تصویرها و پیوندها را بررسی کنید")
		return
	}
	id := pid(r, "id")
	var exists bool
	a.DB.QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM `+profileOwners[t].Table+` WHERE id=$1)`, id).Scan(&exists)
	if !exists {
		httpErr(w, 404, "یافت نشد")
		return
	}
	j := func(v any) string { b, _ := json.Marshal(v); return string(b) }
	if _, err := a.DB.Exec(r.Context(), `INSERT INTO profile_pages(owner_type,owner_id,enabled,headline,intro,bio,cover_url,photo_url,quote,quote_by,accent,facts,timeline,gallery,links,updated_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb,$15::jsonb,now())
ON CONFLICT (owner_type,owner_id) DO UPDATE SET enabled=$3,headline=$4,intro=$5,bio=$6,cover_url=$7,photo_url=$8,quote=$9,quote_by=$10,accent=$11,
facts=$12::jsonb,timeline=$13::jsonb,gallery=$14::jsonb,links=$15::jsonb,updated_at=now()`,
		t, id, in.Enabled, in.Headline, in.Intro, in.Bio, in.CoverURL, in.PhotoURL, in.Quote, in.QuoteBy, in.Accent, j(in.Facts), j(in.Timeline), j(in.Gallery), j(in.Links)); err != nil {
		httpErr(w, 500, "ذخیره نشد")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AdminProfileDelete(w http.ResponseWriter, r *http.Request) {
	t, ok := ownerType(r)
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.DB.Exec(r.Context(), `DELETE FROM profile_pages WHERE owner_type=$1 AND owner_id=$2`, t, pid(r, "id"))
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
