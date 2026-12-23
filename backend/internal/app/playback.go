package app

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
)

func (a *App) PlayEvent(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MediaID int64 `json:"media_id"`
		Seconds int   `json:"seconds"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || in.MediaID == 0 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	ctx := r.Context()
	pipe := a.RDB.Pipeline()
	pipe.Incr(ctx, "views:"+strconv.FormatInt(in.MediaID, 10))
	pipe.XAdd(ctx, &redis.XAddArgs{Stream: "events:play", MaxLen: 1000000, Approx: true,
		Values: map[string]any{"media_id": in.MediaID, "seconds": in.Seconds}})
	pipe.Exec(ctx)
	a.countPlayDaily(ctx, in.MediaID)
	w.WriteHeader(http.StatusAccepted)
}

func mid(r *http.Request) int64 {
	n, _ := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	return n
}

func (a *App) SaveProgress(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Position int `json:"position_sec"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	_, err := a.DB.Exec(r.Context(), `INSERT INTO play_progress(user_id,media_id,position_sec) VALUES($1,$2,$3)
ON CONFLICT (user_id,media_id) DO UPDATE SET position_sec=EXCLUDED.position_sec, updated_at=now()`, uid(r), mid(r), in.Position)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) GetProgress(w http.ResponseWriter, r *http.Request) {
	var p int
	a.DB.QueryRow(r.Context(), `SELECT position_sec FROM play_progress WHERE user_id=$1 AND media_id=$2`, uid(r), mid(r)).Scan(&p)
	writeJSON(w, 200, map[string]int{"position_sec": p})
}

func (a *App) AddFavorite(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `INSERT INTO favorites(user_id,media_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, uid(r), mid(r))
	a.recSoftDrop(r.Context(), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) DelFavorite(w http.ResponseWriter, r *http.Request) {
	a.DB.Exec(r.Context(), `DELETE FROM favorites WHERE user_id=$1 AND media_id=$2`, uid(r), mid(r))
	a.recSoftDrop(r.Context(), uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}
