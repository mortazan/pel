package app

import (
	"context"
	"math"
	"net/http"
	"sort"
	"time"

	"github.com/go-chi/chi/v5"
)

func numF(v any) float64 {
	switch x := v.(type) {
	case int64:
		return float64(x)
	case int32:
		return float64(x)
	case int:
		return float64(x)
	case float64:
		return x
	}
	return 0
}

func boolV(v any) bool { b, _ := v.(bool); return b }

// relatedFor آثار مرتبط را امتیازدهی می‌کند: اول موارد سنجاق‌شده توسط مدیر، سپس بر پایه تگ مشترک،
// مداح، شاعر، هیئت، موضوع و هم‌نوع بودن (صوت با صوت، ویدئو با ویدئو). موارد «پنهان» هرگز نمی‌آیند.
func (a *App) relatedFor(ctx context.Context, id int64, limit int) ([]map[string]any, error) {
	rows, err := a.rowsJSON(ctx, `WITH me AS (SELECT m.id,m.kind,m.artist_id,m.hayat_id,(SELECT l.poet_id FROM lyrics l WHERE l.media_id=m.id LIMIT 1) AS poet_id FROM media m WHERE m.id=$1),
cand AS (
 SELECT related_id AS id FROM media_related WHERE media_id=$1 AND mode='pin'
 UNION SELECT b.media_id FROM (SELECT tag_id FROM media_tags WHERE media_id=$1 LIMIT 8) a
   CROSS JOIN LATERAL (SELECT media_id FROM media_tags WHERE tag_id=a.tag_id AND media_id<>$1 ORDER BY media_id DESC LIMIT 40) b
 UNION SELECT b.media_id FROM (SELECT category_id FROM media_categories WHERE media_id=$1 LIMIT 6) a
   CROSS JOIN LATERAL (SELECT media_id FROM media_categories WHERE category_id=a.category_id AND media_id<>$1 ORDER BY media_id DESC LIMIT 30) b
 UNION SELECT id FROM (SELECT m.id FROM media m WHERE m.artist_id=(SELECT artist_id FROM me) AND m.status='published' AND m.id<>$1 ORDER BY m.views DESC LIMIT 60) ar
 UNION SELECT id FROM (SELECT m.id FROM media m WHERE m.hayat_id=(SELECT hayat_id FROM me) AND m.status='published' AND m.id<>$1 ORDER BY m.views DESC LIMIT 40) hy
 UNION SELECT id FROM (SELECT l.media_id AS id FROM lyrics l WHERE l.poet_id=(SELECT poet_id FROM me) AND l.media_id<>$1 ORDER BY l.media_id DESC LIMIT 40) po
)
SELECT `+cardCols+`,
 COALESCE(p.pos,0) AS pin_pos, (p.related_id IS NOT NULL) AS pinned,
 (SELECT count(*) FROM media_tags x JOIN media_tags y ON x.tag_id=y.tag_id WHERE x.media_id=m.id AND y.media_id=$1) AS shared_tags,
 (SELECT count(*) FROM media_categories x JOIN media_categories y ON x.category_id=y.category_id WHERE x.media_id=m.id AND y.media_id=$1) AS shared_cats,
 (m.artist_id IS NOT NULL AND m.artist_id=me.artist_id) AS same_artist,
 (m.hayat_id IS NOT NULL AND m.hayat_id=me.hayat_id) AS same_hayat,
 (me.poet_id IS NOT NULL AND EXISTS (SELECT 1 FROM lyrics l WHERE l.media_id=m.id AND l.poet_id=me.poet_id)) AS same_poet,
 (m.kind=me.kind) AS same_kind
FROM me CROSS JOIN media m LEFT JOIN artists a ON a.id=m.artist_id
LEFT JOIN media_related p ON p.media_id=$1 AND p.related_id=m.id AND p.mode='pin'
WHERE m.id IN (SELECT id FROM cand) AND m.status='published' AND m.id<>$1
 AND NOT EXISTS (SELECT 1 FROM media_related h WHERE h.media_id=$1 AND h.related_id=m.id AND h.mode='hide')
LIMIT 600`, id)
	if err != nil {
		return nil, err
	}
	type scored struct {
		row   map[string]any
		score float64
		pin   bool
		pos   float64
	}
	list := make([]scored, 0, len(rows))
	for _, r := range rows {
		st, sc := numF(r["shared_tags"]), numF(r["shared_cats"])
		s := 3*math.Min(st, 5) + 2*math.Min(sc, 3) + 0.5*math.Log10(numF(r["views"])+1)
		why, n := "", 0.0
		pick := func(c bool, w string, k float64, pts float64) {
			if c {
				s += pts
				if why == "" {
					why, n = w, k
				}
			}
		}
		pinned := boolV(r["pinned"])
		pick(pinned, "pin", 0, 0)
		pick(st > 0, "tags", st, 0)
		pick(boolV(r["same_artist"]), "artist", 0, 4)
		pick(boolV(r["same_poet"]), "poet", 0, 2)
		pick(boolV(r["same_hayat"]), "hayat", 0, 2)
		pick(sc > 0, "cat", sc, 0)
		pick(boolV(r["same_kind"]), "", 0, 3)
		out := map[string]any{}
		for _, k := range []string{"id", "slug", "title", "kind", "cover_url", "duration_sec", "views", "artist", "artist_slug"} {
			out[k] = r[k]
		}
		out["why"], out["n"] = why, int(n)
		list = append(list, scored{out, s, pinned, numF(r["pin_pos"])})
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].pin != list[j].pin {
			return list[i].pin
		}
		if list[i].pin {
			return list[i].pos < list[j].pos
		}
		return list[i].score > list[j].score
	})
	if len(list) > limit {
		list = list[:limit]
	}
	res := make([]map[string]any, 0, len(list))
	for _, x := range list {
		res = append(res, x.row)
	}
	return res, nil
}

func (a *App) Related(w http.ResponseWriter, r *http.Request) {
	id, ok := a.mediaIDBySlug(r.Context(), chi.URLParam(r, "slug"))
	if !ok {
		httpErr(w, 404, "یافت نشد")
		return
	}
	limit := intParam(r.URL.Query().Get("limit"), 16, 1, 40)
	// نتیجه ۵ دقیقه در Redis و CDN کش می‌شود؛ هزینه این پرس‌وجو به تعداد آثار بستگی ندارد (هر منبع کاندید سقف دارد)
	a.cached(w, r, 5*time.Minute, func() (any, int) {
		items, err := a.relatedFor(r.Context(), id, limit)
		if err != nil {
			return map[string]string{"error": "خطای سرور"}, 500
		}
		return items, 200
	})
}

// AdminRelatedGet: آنچه کاربر می‌بیند (preview) به‌علاوه فهرست سنجاق‌شده و پنهان‌شده.
func (a *App) AdminRelatedGet(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	ctx := r.Context()
	card := func(mode string) []map[string]any {
		rows, _ := a.rowsJSON(ctx, `SELECT `+cardCols+`,m.status FROM media_related x JOIN media m ON m.id=x.related_id LEFT JOIN artists a ON a.id=m.artist_id WHERE x.media_id=$1 AND x.mode=$2 ORDER BY x.pos,m.id`, id, mode)
		return rows
	}
	prev, err := a.relatedFor(ctx, id, 30)
	if err != nil {
		prev = []map[string]any{}
	}
	writeJSON(w, 200, map[string]any{"pinned": card("pin"), "hidden": card("hide"), "preview": prev})
}

// AdminRelatedPut: بدنه {"pinned":[id...],"hidden":[id...]}
func (a *App) AdminRelatedPut(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	var in struct {
		Pinned []int64 `json:"pinned"`
		Hidden []int64 `json:"hidden"`
	}
	if !decode(r, &in) || len(in.Pinned) > 30 || len(in.Hidden) > 200 {
		httpErr(w, 400, "حداکثر ۳۰ مورد سنجاق‌شده و ۲۰۰ مورد حذف‌شده")
		return
	}
	ctx := r.Context()
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(ctx)
	tx.Exec(ctx, `DELETE FROM media_related WHERE media_id=$1`, id)
	seen := map[int64]bool{id: true}
	for i, rid := range in.Pinned {
		if seen[rid] {
			continue
		}
		seen[rid] = true
		tx.Exec(ctx, `INSERT INTO media_related(media_id,related_id,mode,pos) SELECT $1,$2,'pin',$3 WHERE EXISTS (SELECT 1 FROM media WHERE id=$2)`, id, rid, i)
	}
	for _, rid := range in.Hidden {
		if seen[rid] {
			continue
		}
		seen[rid] = true
		tx.Exec(ctx, `INSERT INTO media_related(media_id,related_id,mode) SELECT $1,$2,'hide' WHERE EXISTS (SELECT 1 FROM media WHERE id=$2)`, id, rid)
	}
	if tx.Commit(ctx) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
