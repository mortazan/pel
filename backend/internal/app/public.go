package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
)

// ---------- خانه شخصی‌سازی‌شده ----------

func (a *App) Home(w http.ResponseWriter, r *http.Request) {
	build := func() (any, int) {
		ctx := r.Context()
		u := optUID(r)
		out := map[string]any{}
		base := `SELECT ` + cardCols + ` FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.status='published'`
		if v, err := a.rowsJSON(ctx, base+` ORDER BY m.id DESC LIMIT 12`); err == nil {
			out["new"] = v
		}
		if v, err := a.rowsJSON(ctx, base+` AND m.published_at > now() - interval '30 days' ORDER BY m.views DESC LIMIT 12`); err == nil {
			out["popular"] = v
		}
		if v, err := a.rowsJSON(ctx, `SELECT slug,name,kind,status,COALESCE(title_now,'') AS title_now FROM channels WHERE status='live' ORDER BY id`); err == nil {
			out["live"] = v
		}
		if u > 0 {
			if v, err := a.rowsJSON(ctx, `SELECT `+cardCols+`,p.position_sec FROM play_progress p JOIN media m ON m.id=p.media_id
LEFT JOIN artists a ON a.id=m.artist_id WHERE p.user_id=$1 AND p.position_sec>10 AND m.status='published'
AND (m.duration_sec IS NULL OR p.position_sec < m.duration_sec-15) ORDER BY p.updated_at DESC LIMIT 12`, u); err == nil {
				out["continue"] = v
			}
			if v, err := a.rowsJSON(ctx, `SELECT `+cardCols+` FROM media m LEFT JOIN artists a ON a.id=m.artist_id WHERE m.status='published'
AND EXISTS (SELECT 1 FROM media_artists z JOIN follows f ON f.target_type='artist' AND f.target_id=z.artist_id AND f.user_id=$1 WHERE z.media_id=m.id) ORDER BY m.id DESC LIMIT 12`, u); err == nil {
				out["followed"] = v
			}
			if v, err := a.rowsJSON(ctx, base+` AND m.id NOT IN (SELECT media_id FROM history WHERE user_id=$1 AND played_at > now() - interval '60 days')
ORDER BY m.views DESC LIMIT 12`, u); err == nil {
				out["not_heard_lately"] = v
			}
		}
		return out, 200
	}
	if optUID(r) == 0 {
		a.cached(w, r, 60*time.Second, build)
		return
	}
	v, code := build()
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, code, v)
}

func (a *App) Credits(w http.ResponseWriter, r *http.Request) {
	id, ok := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	a.respondRows(w, r, `SELECT role,name FROM media_credits WHERE media_id=$1 ORDER BY position,id`, id)
}

// ---------- متن شعر ----------

var lrcRe = regexp.MustCompile(`^\[(\d+):(\d+(?:\.\d+)?)\](.*)$`)

type LyricLine struct {
	T    float64 `json:"t"`
	Text string  `json:"text"`
}

func parseLRC(lrc, plain string) []LyricLine {
	lines := []LyricLine{}
	for _, ln := range strings.Split(lrc, "\n") {
		if m := lrcRe.FindStringSubmatch(strings.TrimSpace(ln)); m != nil {
			mm, _ := strconv.Atoi(m[1])
			ss, _ := strconv.ParseFloat(m[2], 64)
			lines = append(lines, LyricLine{T: float64(mm)*60 + ss, Text: strings.TrimSpace(m[3])})
		}
	}
	rows := []string{}
	for _, ln := range strings.Split(plain, "\n") {
		if t := strings.TrimSpace(ln); t != "" {
			rows = append(rows, t)
		}
	}
	if len(rows) == 0 {
		return lines
	}
	if len(lines) == 0 {
		out := make([]LyricLine, len(rows))
		for i, t := range rows {
			out[i] = LyricLine{T: -1, Text: t}
		}
		return out
	}
	if len(rows) == len(lines) {
		return lines
	}
	// زمان‌بندی ناقص: همه مصرع‌های متن ساده نمایش داده می‌شوند و مصرع‌های بی‌زمان t=-1 می‌گیرند
	// (مثل فهرست ثبت زمان در پنل). مصرع زمان‌داری که در متن ساده نیست، در جای زمانی خودش می‌ماند.
	out := make([]LyricLine, 0, len(rows)+len(lines))
	k, hits := 0, 0
	for _, t := range rows {
		hit := false
		for j := k; j < len(lines); j++ {
			if lines[j].Text == t {
				out = append(out, lines[k:j]...) // زمان‌دارهای بدون جفت قبل از این مصرع
				out = append(out, lines[j])
				k, hit = j+1, true
				hits++
				break
			}
		}
		if !hit {
			out = append(out, LyricLine{T: -1, Text: t})
		}
	}
	if hits == 0 { // متن LRC با متن ساده هم‌خوان نیست؛ همان LRC نمایش داده شود
		return lines
	}
	return append(out, lines[k:]...)
}

func (a *App) getLyrics(r *http.Request) (poet, plain, lrc, trans string, review bool, ok bool) {
	id, found := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !found {
		return
	}
	var p, t *string
	err := a.DB.QueryRow(r.Context(), `SELECT poet,plain,lrc,translation,needs_review FROM lyrics WHERE media_id=$1`, id).Scan(&p, &plain, &lrc, &t, &review)
	if err != nil {
		return
	}
	if p != nil {
		poet = *p
	}
	if t != nil {
		trans = *t
	}
	ok = true
	return
}

func (a *App) Lyrics(w http.ResponseWriter, r *http.Request) {
	poet, plain, lrc, trans, review, ok := a.getLyrics(r)
	if !ok {
		httpErr(w, 404, "متنی ثبت نشده")
		return
	}
	writeJSON(w, 200, map[string]any{"poet": poet, "lines": parseLRC(lrc, plain), "translation": trans, "synced": lrc != "", "needs_review": review})
}

func srtTime(t float64) string {
	ms := int(t * 1000)
	return fmt.Sprintf("%02d:%02d:%02d,%03d", ms/3600000, (ms/60000)%60, (ms/1000)%60, ms%1000)
}

func (a *App) LyricsDownload(w http.ResponseWriter, r *http.Request) {
	_, plain, lrc, _, _, ok := a.getLyrics(r)
	if !ok {
		httpErr(w, 404, "متنی ثبت نشده")
		return
	}
	lines := parseLRC(lrc, plain)
	format := r.URL.Query().Get("format")
	var b strings.Builder
	ctype := "text/plain; charset=utf-8"
	switch format {
	case "lrc":
		b.WriteString(lrc)
		ctype = "text/plain; charset=utf-8"
	case "srt", "vtt":
		if format == "vtt" {
			b.WriteString("WEBVTT\n\n")
		}
		for i, l := range lines {
			if l.T < 0 {
				continue
			}
			end := l.T + 4
			if i+1 < len(lines) && lines[i+1].T > l.T {
				end = lines[i+1].T
			}
			s, e := srtTime(l.T), srtTime(end)
			if format == "vtt" {
				s, e = strings.Replace(s, ",", ".", 1), strings.Replace(e, ",", ".", 1)
			} else {
				fmt.Fprintf(&b, "%d\n", i+1)
			}
			fmt.Fprintf(&b, "%s --> %s\n%s\n\n", s, e, l.Text)
		}
	default:
		format = "txt"
		for _, l := range lines {
			b.WriteString(l.Text + "\n")
		}
	}
	// ?inline=1 برای ‌<track> پخش‌کننده ویدئو: نوع text/vtt و بدون دانلود اجباری
	if r.URL.Query().Get("inline") == "1" && format == "vtt" {
		w.Header().Set("Content-Type", "text/vtt; charset=utf-8")
		w.Header().Set("Cache-Control", "public, s-maxage=300")
		w.Write([]byte(b.String()))
		return
	}
	w.Header().Set("Content-Type", ctype)
	w.Header().Set("Content-Disposition", `attachment; filename="lyrics.`+format+`"`)
	w.Write([]byte(b.String()))
}

// ---------- گالری، تقویم، فروشگاه ----------

func (a *App) Gallery(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	sql := `SELECT id,slug,title,url,COALESCE(thumb_url,url) AS thumb_url,width,height,orientation,photographer,place,license,tags FROM images WHERE true`
	args := []any{}
	if v := q.Get("orientation"); v == "landscape" || v == "portrait" || v == "square" {
		args = append(args, v)
		sql += fmt.Sprintf(" AND orientation=$%d", len(args))
	}
	if v := q.Get("tag"); v != "" {
		args = append(args, v)
		sql += fmt.Sprintf(" AND $%d = ANY(tags)", len(args))
	}
	if v, err := strconv.ParseInt(q.Get("cursor"), 10, 64); err == nil {
		args = append(args, v)
		sql += fmt.Sprintf(" AND id<$%d", len(args))
	}
	sql += " ORDER BY id DESC LIMIT 48"
	a.respondRows(w, r, sql, args...)
}

func (a *App) EventsUpcoming(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,title,occasion,event_date,hijri_label,shamsi_label,description,category_slug,
(event_date - current_date) AS days_left FROM events WHERE event_date>=current_date ORDER BY event_date LIMIT 30`)
}

func (a *App) Products(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,slug,title,kind,price,preview_url,meta FROM products ORDER BY id DESC LIMIT 100`)
}

// ---------- کانال‌های زنده و رادیو ----------

func (a *App) Channels(w http.ResponseWriter, r *http.Request) {
	a.respondRows(w, r, `SELECT id,slug,name,kind,play_id,status,COALESCE(title_now,'') AS title_now,COALESCE(next_title,'') AS next_title,next_at,
COALESCE(announcement,'') AS announcement,COALESCE(smart_slug,'') AS smart_slug FROM channels ORDER BY status='live' DESC, id`)
}

func (a *App) ChannelGet(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT id,slug,name,kind,play_id,status,COALESCE(title_now,'') AS title_now,COALESCE(next_title,'') AS next_title,next_at,
COALESCE(announcement,'') AS announcement FROM channels WHERE slug=$1`, chi.URLParam(r, "slug"))
	if err != nil || len(rows) == 0 {
		httpErr(w, 404, "یافت نشد")
		return
	}
	c := rows[0]
	if c["status"] == "live" {
		c["hls_url"] = fmt.Sprintf("%s/live/%v.m3u8", a.Cfg.LiveHLSBase, c["play_id"])
	}
	delete(c, "play_id")
	n, _ := a.RDB.ZCard(r.Context(), "viewers:"+chi.URLParam(r, "slug")).Result()
	c["viewers"] = n
	writeJSON(w, 200, c)
}

func (a *App) Heartbeat(w http.ResponseWriter, r *http.Request) {
	var in struct {
		CID string `json:"cid"`
	}
	if !decode(r, &in) || in.CID == "" {
		httpErr(w, 400, "cid لازم است")
		return
	}
	key := "viewers:" + chi.URLParam(r, "slug")
	now := time.Now().Unix()
	pipe := a.RDB.Pipeline()
	pipe.ZAdd(r.Context(), key, redis.Z{Score: float64(now), Member: in.CID})
	pipe.ZRemRangeByScore(r.Context(), key, "-inf", strconv.FormatInt(now-45, 10))
	card := pipe.ZCard(r.Context(), key)
	pipe.Expire(r.Context(), key, 2*time.Minute)
	pipe.Exec(r.Context())
	writeJSON(w, 200, map[string]int64{"viewers": card.Val()})
}

// ---------- سئو ----------

func (a *App) JSONLD(w http.ResponseWriter, r *http.Request) {
	var title, desc, kind, cover, hls string
	var dur, rsum, rcnt int
	var pub *time.Time
	slug := chi.URLParam(r, "slug")
	err := a.DB.QueryRow(r.Context(), `SELECT title,COALESCE(description,''),kind,COALESCE(cover_url,''),COALESCE(duration_sec,0),COALESCE(hls_path,''),published_at,rating_sum,rating_count
FROM media WHERE slug=$1 AND status='published'`, slug).Scan(&title, &desc, &kind, &cover, &dur, &hls, &pub, &rsum, &rcnt)
	if err != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	typ := "VideoObject"
	if kind == "audio" {
		typ = "AudioObject"
	}
	doc := map[string]any{"@context": "https://schema.org", "@type": typ, "name": title, "description": desc,
		"duration": isoDuration(dur), "contentUrl": a.Cfg.MediaBaseURL + "/" + hls, "url": a.Cfg.SiteURL + "/m/" + slug}
	if cover != "" {
		doc["thumbnailUrl"] = cover
	}
	if pub != nil {
		doc["uploadDate"] = pub.Format(time.RFC3339)
	}
	// داده ساختاریافته امتیاز فقط با حداقل ۵ رأی (قواعد گوگل برای محتوای واقعی)
	if rcnt >= 5 {
		doc["aggregateRating"] = map[string]any{"@type": "AggregateRating", "ratingValue": fmt.Sprintf("%.1f", float64(rsum)/float64(rcnt)), "ratingCount": rcnt, "bestRating": 5, "worstRating": 1}
	}
	w.Header().Set("Content-Type", "application/ld+json; charset=utf-8")
	w.Header().Set("Cache-Control", "public, s-maxage=600")
	json.NewEncoder(w).Encode(doc)
}

// ---------- hook پخش زنده (SRS) ----------

func (a *App) srsHook(publish bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Stream string `json:"stream"`
			Param  string `json:"param"`
		}
		if !decode(r, &in) {
			w.Write([]byte("1"))
			return
		}
		if publish {
			secret := ""
			for _, kv := range strings.Split(strings.TrimPrefix(in.Param, "?"), "&") {
				if strings.HasPrefix(kv, "secret=") {
					secret = strings.TrimPrefix(kv, "secret=")
				}
			}
			var chID int64
			var prev string
			if a.DB.QueryRow(r.Context(), `SELECT id,status FROM channels WHERE play_id=$1 AND stream_key=$2`, in.Stream, secret).Scan(&chID, &prev) != nil {
				w.Write([]byte("1"))
				return
			}
			tag, err := a.DB.Exec(r.Context(), `UPDATE channels SET status='live' WHERE id=$1`, chID)
			if err != nil || tag.RowsAffected() == 0 {
				w.Write([]byte("1"))
				return
			}
			// اعلان شروع پخش؛ برای قطع و وصل‌های پیاپی، ۳۰ دقیقه فاصله
			if prev != "live" {
				if ok, _ := a.RDB.SetNX(r.Context(), "live:notified:"+strconv.FormatInt(chID, 10), 1, 30*time.Minute).Result(); ok {
					a.RDB.RPush(r.Context(), "queue:notify:live", chID)
				}
			}
		} else {
			a.DB.Exec(r.Context(), `UPDATE channels SET status='offline' WHERE play_id=$1`, in.Stream)
		}
		w.Write([]byte("0"))
	}
}

func (a *App) SRSPublish(w http.ResponseWriter, r *http.Request)   { a.srsHook(true)(w, r) }
func (a *App) SRSUnpublish(w http.ResponseWriter, r *http.Request) { a.srsHook(false)(w, r) }
