package app

import (
	"encoding/json"
	"net/http"
	"strings"
)

var followTypes = map[string]bool{"artist": true, "poet": true, "speaker": true, "hayat": true, "topic": true, "style": true, "occasion": true, "speech_topic": true, "playlist": true, "channel": true}

func (a *App) Follow(w http.ResponseWriter, r *http.Request) {
	t := chiParam(r, "type")
	if !followTypes[t] {
		httpErr(w, 400, "نوع نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `INSERT INTO follows(user_id,target_type,target_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, uid(r), t, pid(r, "id"))
	a.recSoftDrop(r.Context(), uid(r))
	writeJSON(w, 200, map[string]bool{"following": true})
}

func (a *App) Unfollow(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM follows WHERE user_id=$1 AND target_type=$2 AND target_id=$3`, uid(r), chiParam(r, "type"), pid(r, "id"))
	a.recSoftDrop(r.Context(), uid(r))
	writeJSON(w, 200, map[string]bool{"following": false})
}

func (a *App) Library(w http.ResponseWriter, r *http.Request) {
	ctx, u := r.Context(), uid(r)
	out := map[string]any{}
	q := func(key, sql string) {
		if v, err := a.rowsJSON(ctx, sql, u); err == nil {
			out[key] = v
		}
	}
	q("favorites", `SELECT `+cardCols+` FROM favorites f JOIN media m ON m.id=f.media_id LEFT JOIN artists a ON a.id=m.artist_id WHERE f.user_id=$1 AND m.status='published' ORDER BY m.id DESC LIMIT 100`)
	q("history", `SELECT `+cardCols+`,h.played_at FROM (SELECT DISTINCT ON (media_id) media_id,played_at FROM history WHERE user_id=$1 ORDER BY media_id,played_at DESC) h
JOIN media m ON m.id=h.media_id LEFT JOIN artists a ON a.id=m.artist_id ORDER BY h.played_at DESC LIMIT 100`)
	q("bookmarks", `SELECT b.id,b.position_sec,b.note,m.slug,m.title FROM bookmarks b JOIN media m ON m.id=b.media_id WHERE b.user_id=$1 ORDER BY b.id DESC LIMIT 100`)
	q("playlists", `SELECT id,title,COALESCE(cover_url,'') AS cover_url,visibility,(SELECT count(*) FROM playlist_items i WHERE i.playlist_id=playlists.id) AS items FROM playlists WHERE owner_id=$1 AND NOT curated ORDER BY id DESC`)
	q("follows", `SELECT target_type,target_id FROM follows WHERE user_id=$1`)
	q("orders", `SELECT id,type,status,price,created_at FROM orders WHERE user_id=$1 ORDER BY id DESC LIMIT 50`)
	writeJSON(w, 200, out)
}

func (a *App) AddHistory(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaID int64 `json:"media_id"`
		Pos     int   `json:"position_sec"`
	}
	if !decode(r, &in) || in.MediaID == 0 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `INSERT INTO history(user_id,media_id,position_sec) VALUES($1,$2,$3)`, uid(r), in.MediaID, in.Pos)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) ClearHistory(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM history WHERE user_id=$1`, uid(r))
	a.DB.Exec(r.Context(), `DELETE FROM reel_views WHERE user_id=$1`, uid(r))
	a.recDropCache(r.Context(), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) AddBookmark(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaID int64  `json:"media_id"`
		Pos     int    `json:"position_sec"`
		Note    string `json:"note"`
	}
	if !decode(r, &in) || in.MediaID == 0 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `INSERT INTO bookmarks(user_id,media_id,position_sec,note) VALUES($1,$2,$3,$4)`, uid(r), in.MediaID, in.Pos, in.Note)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DelBookmark(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM bookmarks WHERE id=$1 AND user_id=$2`, pid(r, "id"), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ---------- پلی‌لیست کاربر ----------

type plIn struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Visibility  string `json:"visibility"`
}

func (a *App) PlCreate(w http.ResponseWriter, r *http.Request) {
	var in plIn
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" {
		httpErr(w, 400, "عنوان لازم است")
		return
	}
	if in.Visibility != "public" && in.Visibility != "link" {
		in.Visibility = "private"
	}
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO playlists(owner_id,title,description,visibility,share_token) VALUES($1,$2,$3,$4,$5) RETURNING id`,
		uid(r), in.Title, in.Description, in.Visibility, randHex(12)).Scan(&id)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, map[string]int64{"id": id})
}

func (a *App) ownsPlaylist(r *http.Request) bool {
	var n int
	a.DB.QueryRow(r.Context(), `SELECT 1 FROM playlists WHERE id=$1 AND owner_id=$2`, pid(r, "id"), uid(r)).Scan(&n)
	return n == 1
}

func (a *App) PlUpdate(w http.ResponseWriter, r *http.Request) {
	var in plIn
	if !a.ownsPlaylist(r) || !decode(r, &in) {
		httpErr(w, 403, "دسترسی ممنوع")
		return
	}
	a.DB.Exec(r.Context(), `UPDATE playlists SET title=COALESCE(NULLIF($2,''),title), description=COALESCE(NULLIF($3,''),description),
visibility=COALESCE(NULLIF($4,''),visibility) WHERE id=$1`, pid(r, "id"), in.Title, in.Description, in.Visibility)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) PlDelete(w http.ResponseWriter, r *http.Request) {
	if !a.ownsPlaylist(r) {
		httpErr(w, 403, "دسترسی ممنوع")
		return
	}
	a.DB.Exec(r.Context(), `DELETE FROM playlists WHERE id=$1`, pid(r, "id"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) PlAddItems(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaIDs []int64 `json:"media_ids"`
	}
	if !a.ownsPlaylist(r) || !decode(r, &in) {
		httpErr(w, 403, "دسترسی ممنوع")
		return
	}
	for _, m := range in.MediaIDs {
		a.DB.Exec(r.Context(), `INSERT INTO playlist_items(playlist_id,media_id,position)
VALUES($1,$2,COALESCE((SELECT max(position)+1 FROM playlist_items WHERE playlist_id=$1),0)) ON CONFLICT DO NOTHING`, pid(r, "id"), m)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) PlRemoveItem(w http.ResponseWriter, r *http.Request) {
	if !a.ownsPlaylist(r) {
		httpErr(w, 403, "دسترسی ممنوع")
		return
	}
	a.DB.Exec(r.Context(), `DELETE FROM playlist_items WHERE playlist_id=$1 AND media_id=$2`, pid(r, "id"), pid(r, "mid"))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) PlReorder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaIDs []int64 `json:"media_ids"`
	}
	if !a.ownsPlaylist(r) || !decode(r, &in) {
		httpErr(w, 403, "دسترسی ممنوع")
		return
	}
	for i, m := range in.MediaIDs {
		a.DB.Exec(r.Context(), `UPDATE playlist_items SET position=$3 WHERE playlist_id=$1 AND media_id=$2`, pid(r, "id"), m, i)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// PlGet پلی‌لیست را برای مالک، یا اگر عمومی باشد، یا با token نمایش می‌دهد.
func (a *App) PlGet(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	var title, vis, token, desc, cover, style string
	var owner int64
	var curated bool
	err := a.DB.QueryRow(r.Context(), `SELECT title,visibility,COALESCE(share_token,''),COALESCE(owner_id,0),COALESCE(description,''),COALESCE(cover_url,''),curated,cover_style FROM playlists WHERE id=$1`, pid(r, "id")).Scan(&title, &vis, &token, &owner, &desc, &cover, &curated, &style)
	if err != nil {
		httpErr(w, 404, "یافت نشد")
		return
	}
	allowed := vis == "public" || (optUID(r) != 0 && optUID(r) == owner) || (vis == "link" && r.URL.Query().Get("token") == token)
	if !allowed {
		httpErr(w, 403, "دسترسی ممنوع")
		return
	}
	items, _ := a.rowsJSON(r.Context(), `SELECT `+cardCols+` FROM playlist_items i JOIN media m ON m.id=i.media_id LEFT JOIN artists a ON a.id=m.artist_id
WHERE i.playlist_id=$1 AND m.status='published' ORDER BY i.position`, pid(r, "id"))
	resp := map[string]any{"title": title, "visibility": vis, "items": items, "description": desc, "cover_url": cover, "curated": curated, "cover_style": style}
	if optUID(r) == owner && !curated {
		resp["share_token"] = token
	}
	writeJSON(w, 200, resp)
}

// ---------- تعامل ----------


func (a *App) ToggleLike(w http.ResponseWriter, r *http.Request) {
	t := chiParam(r, "type")
	if t != "media" && t != "comment" && t != "reel" {
		httpErr(w, 400, "نوع نامعتبر")
		return
	}
	tag, _ := a.DB.Exec(r.Context(), `INSERT INTO likes(user_id,target_type,target_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, uid(r), t, pid(r, "id"))
	liked := tag.RowsAffected() == 1
	if !liked {
		a.DB.Exec(r.Context(), `DELETE FROM likes WHERE user_id=$1 AND target_type=$2 AND target_id=$3`, uid(r), t, pid(r, "id"))
	}
	if t != "comment" { // پسند نظر در پیشنهادها اثری ندارد
		a.recSoftDrop(r.Context(), uid(r))
	}
	writeJSON(w, 200, map[string]bool{"liked": liked})
}


// ---------- سفارش و اعلان ----------

var orderTypes = map[string]bool{"design": true, "production": true, "live": true, "photo": true, "editing": true, "reels": true, "hayat_request": true}

func (a *App) CreateOrder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Type    string          `json:"type"`
		Details json.RawMessage `json:"details"`
	}
	if !decode(r, &in) || !orderTypes[in.Type] {
		httpErr(w, 400, "نوع سفارش نامعتبر است")
		return
	}
	if len(in.Details) == 0 {
		in.Details = json.RawMessage(`{}`)
	}
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO orders(user_id,type,details) VALUES($1,$2,$3::jsonb) RETURNING id`, uid(r), in.Type, string(in.Details)).Scan(&id)
	if err != nil {
		httpErr(w, 400, "جزئیات سفارش نامعتبر است")
		return
	}
	a.notify(r.Context(), uid(r), "order_created", map[string]any{"order_id": id})
	writeJSON(w, 200, map[string]int64{"id": id})
}



func (a *App) DeleteAccount(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM users WHERE id=$1`, uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}
