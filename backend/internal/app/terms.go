package app

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"
)

// MediaTerms همه «دسته‌بندی‌ها»ی یک اثر (بر اساس slug). هر فهرست می‌تواند خالی باشد.
type MediaTerms struct {
	Madah       []string `json:"madah"`
	Sokhanran   []string `json:"sokhanran"`
	Poet        []string `json:"poet"`
	Hayat       []string `json:"hayat"`
	Occasion    []string `json:"occasion"`
	Style       []string `json:"style"`
	SpeechTopic []string `json:"speech_topic"`
	Other       []string `json:"other"`
}

type TermRef struct {
	Slug   string `json:"slug"`
	Name   string `json:"name"`
	Role   string `json:"role,omitempty"`
	Avatar string `json:"avatar_url,omitempty"`
}

const primarySQL = `UPDATE media m SET
artist_id=(SELECT ma.artist_id FROM media_artists ma JOIN artists x ON x.id=ma.artist_id WHERE ma.media_id=m.id ORDER BY (x.role<>'madah'), ma.position LIMIT 1),
hayat_id=(SELECT hayat_id FROM media_hayats WHERE media_id=m.id ORDER BY position LIMIT 1)
WHERE m.id = ANY($1)`

// applyTerms همه اتصال‌های یک اثر را یک‌جا جایگزین می‌کند.
func applyTerms(ctx context.Context, tx pgx.Tx, id int64, t MediaTerms) error {
	var err error
	exec := func(sql string, args ...any) {
		if err == nil {
			_, err = tx.Exec(ctx, sql, args...)
		}
	}
	for _, table := range []string{"media_artists", "media_hayats", "media_poets", "media_categories"} {
		exec(`DELETE FROM `+table+` WHERE media_id=$1`, id)
	}
	pos := 0
	for role, list := range [][]string{t.Madah, t.Sokhanran} {
		for _, s := range list {
			exec(`INSERT INTO media_artists(media_id,artist_id,position) SELECT $1,id,$3 FROM artists WHERE slug=$2 AND role=$4 ON CONFLICT DO NOTHING`,
				id, s, pos, []string{"madah", "sokhanran"}[role])
			pos++
		}
	}
	for i, s := range t.Poet {
		exec(`INSERT INTO media_poets(media_id,poet_id,position) SELECT $1,id,$3 FROM poets WHERE slug=$2 ON CONFLICT DO NOTHING`, id, s, i)
	}
	for i, s := range t.Hayat {
		exec(`INSERT INTO media_hayats(media_id,hayat_id,position) SELECT $1,id,$3 FROM hayats WHERE slug=$2 ON CONFLICT DO NOTHING`, id, s, i)
	}
	for kind, list := range map[string][]string{"occasion": t.Occasion, "style": t.Style, "speech_topic": t.SpeechTopic, "": t.Other} {
		for _, s := range list {
			exec(`INSERT INTO media_categories(media_id,category_id) SELECT $1,id FROM categories WHERE slug=$2
AND (kind=$3 OR ($3='' AND kind NOT IN ('occasion','style','speech_topic'))) ON CONFLICT DO NOTHING`, id, s, kind)
		}
	}
	exec(primarySQL, []int64{id})
	// شاعرِ متن شعر با انتخاب مدیر یکی می‌شود
	exec(`UPDATE lyrics SET poet_id=(SELECT poet_id FROM media_poets WHERE media_id=$1 ORDER BY position LIMIT 1),
poet=(SELECT string_agg(p.name,'، ' ORDER BY mp.position) FROM media_poets mp JOIN poets p ON p.id=mp.poet_id WHERE mp.media_id=$1)
WHERE media_id=$1 AND (poet_id IS NOT NULL OR EXISTS (SELECT 1 FROM media_poets WHERE media_id=$1))`, id)
	return err
}

func (a *App) saveTerms(ctx context.Context, id int64, t MediaTerms) error {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := applyTerms(ctx, tx, id, t); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (a *App) SetMediaTerms(w http.ResponseWriter, r *http.Request) {
	var t MediaTerms
	if !decode(r, &t) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	id := pid(r, "id")
	var exists bool
	if a.DB.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM media WHERE id=$1)`, id).Scan(&exists) != nil || !exists {
		httpErr(w, 404, "اثر یافت نشد")
		return
	}
	a.snapshot(r, id, "metadata")
	if err := a.saveTerms(r.Context(), id, t); err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	var poet string
	a.DB.QueryRow(r.Context(), `SELECT COALESCE(poet,'') FROM lyrics WHERE media_id=$1`, id).Scan(&poet)
	a.invalidateLists(r)
	writeJSON(w, 200, map[string]any{"ok": true, "lyrics_poet": poet})
}

func (a *App) adminTerms(ctx context.Context, id int64) MediaTerms {
	list := func(sql string) []string {
		out := []string{}
		rows, err := a.DB.Query(ctx, sql, id)
		if err != nil {
			return out
		}
		defer rows.Close()
		for rows.Next() {
			var s string
			if rows.Scan(&s) == nil {
				out = append(out, s)
			}
		}
		return out
	}
	art := func(role string) []string {
		return list(`SELECT x.slug FROM media_artists ma JOIN artists x ON x.id=ma.artist_id WHERE ma.media_id=$1 AND x.role='` + role + `' ORDER BY ma.position`)
	}
	cat := func(cond string) []string {
		return list(`SELECT c.slug FROM media_categories mc JOIN categories c ON c.id=mc.category_id WHERE mc.media_id=$1 AND ` + cond + ` ORDER BY c.name`)
	}
	return MediaTerms{
		Madah: art("madah"), Sokhanran: art("sokhanran"),
		Poet:  list(`SELECT p.slug FROM media_poets x JOIN poets p ON p.id=x.poet_id WHERE x.media_id=$1 ORDER BY x.position`),
		Hayat: list(`SELECT h.slug FROM media_hayats x JOIN hayats h ON h.id=x.hayat_id WHERE x.media_id=$1 ORDER BY x.position`),
		Occasion: cat("c.kind='occasion'"), Style: cat("c.kind='style'"), SpeechTopic: cat("c.kind='speech_topic'"),
		Other: cat("c.kind NOT IN ('occasion','style','speech_topic')"),
	}
}

func (a *App) termRefs(ctx context.Context, sql string, id int64) []TermRef {
	out := []TermRef{}
	rows, err := a.DB.Query(ctx, sql, id)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var t TermRef
		if rows.Scan(&t.Slug, &t.Name, &t.Role, &t.Avatar) == nil {
			out = append(out, t)
		}
	}
	return out
}

func (a *App) mediaArtists(ctx context.Context, id int64) []TermRef {
	return a.termRefs(ctx, `SELECT x.slug,x.name,x.role,COALESCE(x.avatar_url,'') FROM media_artists ma JOIN artists x ON x.id=ma.artist_id WHERE ma.media_id=$1 ORDER BY (x.role<>'madah'), ma.position`, id)
}
func (a *App) mediaPoets(ctx context.Context, id int64) []TermRef {
	return a.termRefs(ctx, `SELECT p.slug,p.name,'',COALESCE(p.avatar_url,'') FROM media_poets x JOIN poets p ON p.id=x.poet_id WHERE x.media_id=$1 ORDER BY x.position`, id)
}
func (a *App) mediaHayats(ctx context.Context, id int64) []TermRef {
	return a.termRefs(ctx, `SELECT h.slug,h.name,'',COALESCE(h.avatar_url,'') FROM media_hayats x JOIN hayats h ON h.id=x.hayat_id WHERE x.media_id=$1 ORDER BY x.position`, id)
}

// mediaIDs شناسه آثار حاصل از یک پرس‌وجو (برای هم‌گام‌سازی پس از حذف).
func (a *App) mediaIDs(ctx context.Context, sql string, arg any) []int64 {
	ids := []int64{}
	rows, err := a.DB.Query(ctx, sql, arg)
	if err != nil {
		return ids
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}
