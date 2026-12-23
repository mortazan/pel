package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

type App struct {
	DB  *pgxpool.Pool
	RDB *redis.Client
	Cfg Config
}

func New(ctx context.Context, cfg Config) (*App, error) {
	pc, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	pc.MaxConns = 40
	db, err := pgxpool.NewWithConfig(ctx, pc)
	if err != nil {
		return nil, err
	}
	ro, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		return nil, err
	}
	return &App{DB: db, RDB: redis.NewClient(ro), Cfg: cfg}, nil
}

// Migrate مهاجرت دیتابیس را با قفل سراسری اجرا می‌کند تا api و worker هم‌زمان جدول نسازند
// (جلوگیری از خطای duplicate key روی pg_type هنگام اولین راه‌اندازی).
func (a *App) Migrate(ctx context.Context) error {
	c, err := a.DB.Acquire(ctx)
	if err != nil {
		return err
	}
	defer c.Release()
	if _, err := c.Exec(ctx, `SELECT pg_advisory_lock(727001)`); err != nil {
		return err
	}
	defer c.Exec(context.Background(), `SELECT pg_advisory_unlock(727001)`)
	if err := a.migrate(ctx); err != nil {
		return err
	}
	go a.buildIndexes()
	return nil
}

func (a *App) migrate(ctx context.Context) error {
	if _, err := a.DB.Exec(ctx, Schema); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema2); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema3); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema4); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema5); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema6); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema7); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema8); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema9); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema10); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema11); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema12); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema13); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema14); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema15); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema16); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema18); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema19); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema20); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema21); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema22); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema23); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema24); err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, Schema25); err != nil {
		return err
	}
	if err := a.seedOccasionDates(ctx); err != nil {
		return err
	}
	// متنی که مدیر از پنل ذخیره کرده «دستی» علامت می‌خورد تا رونویسی خودکار هرگز رویش ننویسد.
	if _, err := a.DB.Exec(ctx, `ALTER TABLE lyrics ADD COLUMN IF NOT EXISTS manual BOOLEAN NOT NULL DEFAULT false`); err != nil {
		return err
	}
	// عنوان (alt) و راهنما (title) برای تصویرها و ویدیوهای کتابخانه رسانه
	if _, err := a.DB.Exec(ctx, `ALTER TABLE lib_files ADD COLUMN IF NOT EXISTS alt TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT ''`); err != nil {
		return err
	}
	if a.Cfg.AdminEmail != "" && a.Cfg.AdminPassword != "" {
		h, _ := bcrypt.GenerateFromPassword([]byte(a.Cfg.AdminPassword), bcrypt.DefaultCost)
		_, err := a.DB.Exec(ctx, `INSERT INTO users(email,password_hash,role) VALUES($1,$2,'admin') ON CONFLICT (email) DO NOTHING`, a.Cfg.AdminEmail, string(h))
		return err
	}
	return nil
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func httpErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

// cached پاسخ JSON را در Redis و هدر Cache-Control (برای CDN) کش می‌کند.
func (a *App) cached(w http.ResponseWriter, r *http.Request, ttl time.Duration, build func() (any, int)) {
	key := "c:" + r.URL.RequestURI()
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if b, err := a.RDB.Get(r.Context(), key).Bytes(); err == nil {
		w.Header().Set("Cache-Control", fmt.Sprintf("public, s-maxage=%d, stale-while-revalidate=%d", int(ttl.Seconds()), int(ttl.Seconds())*5))
		w.Header().Set("X-App-Cache", "HIT")
		w.Write(b)
		return
	}
	v, code := build()
	b, _ := json.Marshal(v)
	if code != http.StatusOK {
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(code)
		w.Write(b)
		return
	}
	a.RDB.Set(r.Context(), key, b, ttl)
	w.Header().Set("Cache-Control", fmt.Sprintf("public, s-maxage=%d, stale-while-revalidate=%d", int(ttl.Seconds()), int(ttl.Seconds())*5))
	w.Header().Set("X-App-Cache", "MISS")
	w.Write(b)
}
