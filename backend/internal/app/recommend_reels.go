package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"time"
)

// تب «برای شما» در ریلز: همان علاقه‌های «پیشنهاد برای شما» (مداح، هیئت، شاعر، موضوع) روی ریلزها.
// فقط شناسه و دلیل ریلزها ۱۰ دقیقه کش می‌شود؛ ردیف‌ها هر بار تازه خوانده می‌شوند (پسند و شمارنده‌ها تازه بمانند).

type recReelRef struct {
	ID     int64  `json:"id"`
	Reason string `json:"r"`
}

type recReelPack struct {
	V            int64        `json:"v"`
	S            int64        `json:"s"`
	Personalized bool         `json:"p"`
	Refs         []recReelRef `json:"refs"`
}

func (a *App) buildReelRecs(ctx context.Context, u, salt int64) (recReelPack, error) {
	aff, followed, err := a.recAffinity(ctx, u)
	if err != nil {
		return recReelPack{}, err
	}
	arts, hays, poets, cats := topIDs(aff, "a", 12), topIDs(aff, "h", 6), topIDs(aff, "p", 6), topIDs(aff, "c", 10)
	personalized := len(arts)+len(hays)+len(poets)+len(cats) > 0
	rows, err := a.DB.Query(ctx, `SELECT DISTINCT q.id FROM (
 SELECT t.id FROM unnest($2::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT r.id FROM reels r JOIN media x ON x.id=r.media_id WHERE r.status='published' AND x.artist_id=e.i ORDER BY r.id DESC LIMIT 12) t
 UNION ALL SELECT t.id FROM unnest($3::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT r.id FROM reels r JOIN media x ON x.id=r.media_id WHERE r.status='published' AND x.hayat_id=e.i ORDER BY r.id DESC LIMIT 10) t
 UNION ALL SELECT t.id FROM unnest($4::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT r.id FROM reels r JOIN lyrics l ON l.media_id=r.media_id WHERE r.status='published' AND l.poet_id=e.i ORDER BY r.id DESC LIMIT 10) t
 UNION ALL SELECT t.id FROM unnest($5::bigint[]) AS e(i) CROSS JOIN LATERAL (SELECT r.id FROM reels r JOIN media_categories mc ON mc.media_id=r.media_id WHERE r.status='published' AND mc.category_id=e.i ORDER BY r.id DESC LIMIT 10) t
 UNION ALL (SELECT id FROM reels WHERE status='published' AND published_at > now() - interval '30 days' ORDER BY views DESC LIMIT 40)
) q
WHERE NOT EXISTS (SELECT 1 FROM media_feedback f JOIN reels rr ON rr.media_id=f.media_id WHERE f.user_id=$1 AND f.value=-1 AND rr.id=q.id)
  AND NOT EXISTS (SELECT 1 FROM likes l WHERE l.user_id=$1 AND l.target_type='reel' AND l.target_id=q.id)
  AND (NOT $6::boolean OR NOT EXISTS (SELECT 1 FROM reel_views v WHERE v.user_id=$1 AND v.reel_id=q.id AND v.updated_at > now() - interval '7 days'))`, u, arts, hays, poets, cats, a.learnOn(ctx, u))
	if err != nil {
		return recReelPack{}, err
	}
	ids := []int64{}
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	if len(ids) == 0 {
		return recReelPack{Personalized: personalized, Refs: []recReelRef{}}, nil
	}
	cr, err := a.DB.Query(ctx, `SELECT r.id, r.views, COALESCE(a.name,''), COALESCE(m.artist_id,0), COALESCE(m.hayat_id,0), COALESCE(l.poet_id,0),
COALESCE((SELECT array_agg(category_id) FROM media_categories WHERE media_id=m.id),'{}'::bigint[]),
(EXTRACT(EPOCH FROM now()-COALESCE(r.published_at,now()))/86400.0)::float8
FROM reels r JOIN media m ON m.id=r.media_id LEFT JOIN artists a ON a.id=m.artist_id LEFT JOIN lyrics l ON l.media_id=m.id WHERE r.id = ANY($1)`, ids)
	if err != nil {
		return recReelPack{}, err
	}
	seen := map[int64]bool{}
	cands := []*recCand{}
	for cr.Next() {
		c := &recCand{}
		if cr.Scan(&c.ID, &c.Views, &c.Artist, &c.ArtistID, &c.HayatID, &c.PoetID, &c.Cats, &c.Age) != nil || seen[c.ID] {
			continue
		}
		seen[c.ID] = true
		scoreCand(c, aff, u, salt)
		cands = append(cands, c)
	}
	cr.Close()
	sort.Slice(cands, func(i, j int) bool { return cands[i].Score > cands[j].Score })
	if len(cands) > 300 {
		cands = cands[:300]
	}
	picked := pickDiverse(cands, recPoolSize)
	names := a.recNames(ctx, picked)
	refs := make([]recReelRef, 0, len(picked))
	for _, c := range picked {
		refs = append(refs, recReelRef{ID: c.ID, Reason: recReason(c, names, followed)})
	}
	return recReelPack{Personalized: personalized, Refs: refs}, nil
}

// reelsForYou پاسخ GET /api/reels?tab=foryou[&cursor=N]؛ cursor شماره شروع در فهرست پیشنهادی است.
func (a *App) reelsForYou(w http.ResponseWriter, r *http.Request, u int64) {
	ctx, q := r.Context(), r.URL.Query()
	cur, _ := strconv.Atoi(q.Get("cursor"))
	if cur < 0 {
		cur = 0
	}
	key := fmt.Sprintf("rec:reels:%d", u)
	saltKey := fmt.Sprintf("rec:salt:%d", u)
	if q.Get("refresh") == "1" && u > 0 && cur == 0 && a.rateLimit(ctx, fmt.Sprintf("recr:%d", u), 6, time.Minute) {
		a.RDB.Del(ctx, key)
		if n, err := a.RDB.Incr(ctx, saltKey).Result(); err == nil && n == 1 {
			a.RDB.Expire(ctx, saltKey, 24*time.Hour)
		}
	}
	ver, sver := a.recVer(ctx, u), a.recSoftVer(ctx, u)
	var pack recReelPack
	hit := false
	if s, err := a.RDB.Get(ctx, key).Result(); err == nil && json.Unmarshal([]byte(s), &pack) == nil && recValid(pack.V, pack.S, ver, sver, cur > 0) {
		hit = true
	}
	if !hit {
		salt, _ := a.RDB.Get(ctx, saltKey).Int64()
		p, err := a.buildReelRecs(ctx, u, salt)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
		pack = p
		pack.V, pack.S = ver, sver
		if b, err := json.Marshal(pack); err == nil {
			a.RDB.Set(ctx, key, b, 10*time.Minute)
		}
	}
	total := len(pack.Refs)
	if cur > total {
		cur = total
	}
	end := cur + reelsPage
	if end > total {
		end = total
	}
	page := pack.Refs[cur:end]
	ids := make([]int64, 0, len(page))
	reasons := map[int64]string{}
	for _, ref := range page {
		ids = append(ids, ref.ID)
		reasons[ref.ID] = ref.Reason
	}
	out := []map[string]any{}
	if len(ids) > 0 {
		rows, err := a.rowsJSON(ctx, `SELECT `+reelCols+` FROM reels r JOIN media m ON m.id=r.media_id LEFT JOIN artists a ON a.id=m.artist_id
WHERE r.status='published' AND r.id = ANY($2)`, u, ids)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
		byID := map[int64]map[string]any{}
		for _, rw := range rows {
			if id, ok := rw["id"].(int64); ok {
				byID[id] = rw
			}
		}
		ex := q.Get("exclude")
		for _, id := range ids {
			if rw, ok := byID[id]; ok {
				if ex != "" && rw["slug"] == ex {
					continue
				}
				rw["reason"] = reasons[id]
				out = append(out, rw)
			}
		}
		a.reelURLs(out)
	}
	var next any
	if end < total {
		next = end
	}
	writeJSON(w, 200, map[string]any{"items": out, "next_cursor": next, "personalized": pack.Personalized})
}
