package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"
)

var iranCities = []map[string]any{
	{"name": "تهران", "lat": 35.6892, "lon": 51.3890},
	{"name": "مشهد", "lat": 36.2605, "lon": 59.6168},
	{"name": "قم", "lat": 34.6399, "lon": 50.8759},
	{"name": "اصفهان", "lat": 32.6546, "lon": 51.6680},
	{"name": "شیراز", "lat": 29.5918, "lon": 52.5837},
	{"name": "تبریز", "lat": 38.0962, "lon": 46.2738},
	{"name": "اهواز", "lat": 31.3183, "lon": 48.6706},
	{"name": "کرمانشاه", "lat": 34.3277, "lon": 47.0778},
}

func (a *App) PrayerCities(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "public, max-age=86400")
	writeJSON(w, 200, iranCities)
}

// Prayer اوقات شرعی را از Aladhan می‌گیرد (روش ۷: مؤسسه ژئوفیزیک دانشگاه تهران، نیمه‌شب شرعی جعفری) و ۱۲ ساعت کش می‌کند.
func (a *App) Prayer(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lat, e1 := strconv.ParseFloat(q.Get("lat"), 64)
	lon, e2 := strconv.ParseFloat(q.Get("lon"), 64)
	if e1 != nil || e2 != nil || lat < -90 || lat > 90 || lon < -180 || lon > 180 {
		httpErr(w, 400, "lat و lon نامعتبر است")
		return
	}
	method := 7
	if m, err := strconv.Atoi(q.Get("method")); err == nil && m >= 0 && m <= 23 {
		method = m
	}
	date := q.Get("date")
	if _, err := time.Parse("02-01-2006", date); err != nil {
		date = time.Now().In(time.FixedZone("IRST", 3*3600+1800)).Format("02-01-2006")
	}
	key := fmt.Sprintf("prayer:%.2f:%.2f:%d:%s", lat, lon, method, date)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if b, err := a.RDB.Get(r.Context(), key).Bytes(); err == nil {
		w.Write(b)
		return
	}
	u := fmt.Sprintf("https://api.aladhan.com/v1/timings/%s?latitude=%.4f&longitude=%.4f&method=%d&midnightMode=1", date, lat, lon, method)
	resp, err := httpClient.Get(u)
	if err != nil {
		httpErr(w, 502, "سرویس اوقات شرعی در دسترس نیست")
		return
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var res struct {
		Data struct {
			Timings map[string]string `json:"timings"`
			Date    json.RawMessage   `json:"date"`
		} `json:"data"`
	}
	if resp.StatusCode != 200 || json.Unmarshal(raw, &res) != nil || len(res.Data.Timings) == 0 {
		httpErr(w, 502, "پاسخ نامعتبر از سرویس اوقات شرعی")
		return
	}
	keep := map[string]string{}
	for _, k := range []string{"Fajr", "Sunrise", "Dhuhr", "Sunset", "Maghrib", "Midnight"} {
		keep[k] = res.Data.Timings[k]
	}
	out, _ := json.Marshal(map[string]any{"timings": keep, "date": res.Data.Date, "method": method, "source": "aladhan.com"})
	a.RDB.Set(r.Context(), key, out, 12*time.Hour)
	w.Write(out)
}

// ---------- تنظیمات کاربر ----------

func (a *App) GetSettings(w http.ResponseWriter, r *http.Request) {
	var raw []byte
	if a.DB.QueryRow(r.Context(), `SELECT settings FROM user_settings WHERE user_id=$1`, uid(r)).Scan(&raw) != nil {
		raw = []byte(`{}`)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Write(raw)
}

func (a *App) PutSettings(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	b, err := io.ReadAll(r.Body)
	if err != nil || !json.Valid(b) {
		httpErr(w, 400, "JSON نامعتبر")
		return
	}
	a.DB.Exec(r.Context(), `INSERT INTO user_settings(user_id,settings) VALUES($1,$2::jsonb) ON CONFLICT (user_id) DO UPDATE SET settings=EXCLUDED.settings`, uid(r), string(b))
	writeJSON(w, 200, map[string]bool{"ok": true})
}
