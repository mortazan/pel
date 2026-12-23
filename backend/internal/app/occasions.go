package app

// تاریخ قمری مناسبت‌ها: روز و ماه هر مناسبت، تاریخ امروز و تشخیص مناسبت‌های نزدیک.

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"time"
)

const Schema20 = `
ALTER TABLE categories ADD COLUMN IF NOT EXISTS hijri_month SMALLINT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS hijri_day SMALLINT;
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

// ایران ساعت تابستانی ندارد؛ منطقه ثابت تا به tzdata داخل تصویر داکر وابسته نباشیم.
var tehran = time.FixedZone("Asia/Tehran", 3*3600+1800)

type hijriDate struct {
	Y int `json:"y"`
	M int `json:"m"`
	D int `json:"d"`
}

// hijriOf تاریخ قمری یک روز؛ offset تصحیح مدیر است (مثلا -1 وقتی تقویم ایران یک روز عقب‌تر است).
func hijriOf(t time.Time, offset int) hijriDate {
	t = t.In(tehran)
	n := int(time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC).Unix()/86400) + offset
	i := sort.SearchInts(hijriMonthStarts, n+1) - 1
	if i < 0 || i >= len(hijriMonthStarts)-1 {
		return hijriDate{}
	}
	k := hijriFirstYear*12 + hijriFirstMonth - 1 + i
	return hijriDate{Y: k / 12, M: k%12 + 1, D: n - hijriMonthStarts[i] + 1}
}

// occasionWeight اهمیت امروزِ مناسبتی با ماه و روز داده‌شده (۰ یعنی الان وقتش نیست).
// از دو روز بعد از مناسبت تا هفت روز قبلش فعال است؛ مناسبتِ بدون روز در تمام همان ماه کم‌وزن فعال است.
func occasionWeight(month, day, offset int, now time.Time) float64 {
	if month < 1 {
		return 0
	}
	if day < 1 {
		if hijriOf(now, offset).M == month {
			return 0.3
		}
		return 0
	}
	best := 0.0
	for off := -2; off <= 7; off++ {
		t := now.AddDate(0, 0, off)
		h := hijriOf(t, offset)
		// روز سی‌ام در ماه ۲۹ روزه روی آخرین روز ماه می‌نشیند
		if h.M != month || !(h.D == day || (day == 30 && h.D == 29 && hijriOf(t.AddDate(0, 0, 1), offset).D == 1)) {
			continue
		}
		w := 1 - 0.1*float64(off)
		if off < 0 {
			w = 0.7 + 0.2*float64(off) // دیروز ۰٫۵ و پریروز ۰٫۳
		}
		best = max(best, w)
	}
	return best
}

func (a *App) hijriOffset(ctx context.Context) int {
	var s string
	a.DB.QueryRow(ctx, `SELECT value FROM app_settings WHERE key='hijri_offset'`).Scan(&s)
	n, _ := strconv.Atoi(s)
	return max(-2, min(2, n))
}

// AdminHijri GET/PUT /api/admin/hijri — تاریخ قمری امروز و تصحیح آن.
func (a *App) AdminHijri(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPut {
		var in struct {
			Offset int `json:"offset"`
		}
		if !decode(r, &in) || in.Offset < -2 || in.Offset > 2 {
			httpErr(w, 400, "مقدار تصحیح باید بین ۲- تا ۲+ باشد")
			return
		}
		if _, err := a.DB.Exec(r.Context(), `INSERT INTO app_settings(key,value) VALUES('hijri_offset',$1) ON CONFLICT (key) DO UPDATE SET value=$1`, strconv.Itoa(in.Offset)); err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
		a.invalidateLists(r)
	}
	o := a.hijriOffset(r.Context())
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, map[string]any{"offset": o, "today": hijriOf(time.Now(), o)})
}

// تاریخ‌های پیش‌فرض بر پایه تقویم رایج ایران؛ مدیر می‌تواند همه را تغییر دهد. {ماه، روز}؛ روز صفر یعنی کل ماه.
var occasionDates = map[string][2]int{
	"muharram": {1, 0}, "safar": {2, 0}, "rabi-awal": {3, 0}, "rabi-al-thani": {4, 0}, "jumadi-awal": {5, 0}, "jumadi-al-thani": {6, 0},
	"rajab": {7, 0}, "shaban": {8, 0}, "ramadan": {9, 0}, "shawwal": {10, 0}, "dhul-qaida": {11, 0}, "dhul-hijjah": {12, 0},
	"chavosh-muharram": {1, 1}, "karwan-received-karbala": {1, 2}, "companions-of-imam-hussein": {1, 4}, "hazrat-ali-asghar": {1, 7},
	"hazrat-ali-akbar": {1, 8}, "hazrat-abbas": {1, 9}, "imam-hussein": {1, 10}, "sham-ghariban": {1, 11},
	"hazrat-roghaye": {2, 5}, "arbaein": {2, 20}, "sh-emam-hasan-mojtaba": {2, 28}, "shahadat-emam-reza": {2, 30},
	"ad-mohammad": {3, 17}, "sh-hazrat-masoumeh": {4, 10}, "milad-hazrat-zeynab": {5, 5},
	"shahadat-hazrat-zahra": {6, 3}, "hazrat-umm-al-binin": {6, 13}, "milad_hazrat_zahra": {6, 20},
	"milad-amir-almomenin-ali": {7, 13}, "shahadat-hazrat-zainab": {7, 15}, "eid-mabas": {7, 27},
	"milad-imam-hossein": {8, 3}, "milad-imam-sajjad": {8, 5}, "milad-hazrat-ali-akbar": {8, 11}, "milad-imam-zaman": {8, 15},
	"hazrat-khadijah": {9, 10}, "milad-imam-hasan-mojtaba": {9, 15}, "sh-amir-al-momenin-ali": {9, 21},
	"takhrib-baghi": {10, 8}, "imam-sadegh": {10, 25},
	"milad-hazrat-masoumeh": {11, 1}, "milad-imam-reza": {11, 11}, "shahdat-emam-javad": {11, 30},
	"ezdevaj_hazrat_zahra": {12, 1}, "muslim-ibn-aqeel": {12, 9}, "eid-ghadir": {12, 18},
	// موردهای آزمایشی
	"demo-muharram": {1, 0}, "demo-safar": {2, 0}, "demo-rajab": {7, 0}, "demo-shaban": {8, 0}, "demo-ramadan": {9, 0},
	"demo-arbaeen": {2, 20}, "demo-fatemiyeh": {6, 3}, "demo-ghadir": {12, 18},
}

// fillOccasionDates فقط مناسبت‌هایی را پر می‌کند که هنوز تاریخ ندارند.
func (a *App) fillOccasionDates(ctx context.Context) error {
	for slug, v := range occasionDates {
		if _, err := a.DB.Exec(ctx, `UPDATE categories SET hijri_month=$2, hijri_day=NULLIF($3::int,0) WHERE slug=$1 AND kind='occasion' AND hijri_month IS NULL`, slug, v[0], v[1]); err != nil {
			return err
		}
	}
	return nil
}

// seedOccasionDates فقط یک بار (پس از ارتقا) اجرا می‌شود تا تاریخی که مدیر پاک کرده برنگردد.
func (a *App) seedOccasionDates(ctx context.Context) error {
	var done bool
	if err := a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app_settings WHERE key='occasion_dates_seeded')`).Scan(&done); err != nil || done {
		return err
	}
	if err := a.fillOccasionDates(ctx); err != nil {
		return err
	}
	_, err := a.DB.Exec(ctx, `INSERT INTO app_settings(key,value) VALUES('occasion_dates_seeded','1') ON CONFLICT DO NOTHING`)
	return err
}

func validHijri(m, d *int) bool {
	return (m == nil || (*m >= 0 && *m <= 12)) && (d == nil || (*d >= 0 && *d <= 30))
}
