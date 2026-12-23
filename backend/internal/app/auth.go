package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

type ctxKey string

const claimsKey ctxKey = "claims"

type Claims struct {
	UID  int64  `json:"uid"`
	Role string `json:"role"`
	jwt.RegisteredClaims
}

func (a *App) jwtTTL() time.Duration {
	h := a.Cfg.JWTHours
	if h <= 0 {
		h = 168
	}
	return time.Duration(h) * time.Hour
}

func (a *App) makeToken(uid int64, role string) (string, error) {
	now := time.Now()
	c := Claims{UID: uid, Role: role, RegisteredClaims: jwt.RegisteredClaims{
		ID: randHex(8), IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(a.jwtTTL())),
	}}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString([]byte(a.Cfg.JWTSecret))
}

// ---------- کوکی نشست ----------

// پیشوند __Host- کوکی را به همان دامنه، مسیر / و HTTPS محدود می‌کند (در حالت production).
func (a *App) cookieName() string {
	if a.Cfg.CookieSecure != "" && a.Cfg.CookieDomain == "" {
		return "__Host-p3_session"
	}
	return "p3_session"
}

func (a *App) baseCookie() *http.Cookie {
	return &http.Cookie{
		Name: a.cookieName(), Path: "/", Domain: a.Cfg.CookieDomain,
		HttpOnly: true, Secure: a.Cfg.CookieSecure != "", SameSite: http.SameSiteLaxMode,
	}
}

func (a *App) setSessionCookie(w http.ResponseWriter, tok string) {
	c := a.baseCookie()
	c.Value, c.MaxAge = tok, int(a.jwtTTL().Seconds())
	http.SetCookie(w, c)
}

func (a *App) clearSessionCookie(w http.ResponseWriter) {
	c := a.baseCookie()
	c.Value, c.MaxAge = "", -1
	http.SetCookie(w, c)
}

func (a *App) tokenFrom(r *http.Request) (tok string, fromCookie bool) {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return h[7:], false
	}
	if c, err := r.Cookie(a.cookieName()); err == nil {
		return c.Value, true
	}
	return "", false
}

// برای درخواست‌های تغییردهنده با کوکی، هدر سفارشی لازم است؛ فرم‌ها و سایت‌های دیگر نمی‌توانند آن را بفرستند.
func csrfOK(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	return r.Header.Get("X-Requested-With") == "plan3"
}

func (a *App) parseClaims(ctx context.Context, tok string) *Claims {
	c := &Claims{}
	t, err := jwt.ParseWithClaims(tok, c, func(*jwt.Token) (any, error) { return []byte(a.Cfg.JWTSecret), nil },
		jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !t.Valid {
		return nil
	}
	if c.ID != "" {
		if n, _ := a.RDB.Exists(ctx, "revoked:"+c.ID).Result(); n > 0 {
			return nil
		}
	}
	return c
}

func (a *App) Auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tok, fromCookie := a.tokenFrom(r)
		if tok == "" {
			httpErr(w, 401, "نیاز به ورود")
			return
		}
		if fromCookie && !csrfOK(r) {
			httpErr(w, 403, "درخواست نامعتبر")
			return
		}
		c := a.parseClaims(r.Context(), tok)
		if c == nil {
			httpErr(w, 401, "نشست نامعتبر یا منقضی شده است")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), claimsKey, c)))
	})
}

// OptAuth نشست را در صورت وجود می‌خواند و بدون آن هم درخواست را رد نمی‌کند.
func (a *App) OptAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if tok, fromCookie := a.tokenFrom(r); tok != "" && (!fromCookie || csrfOK(r)) {
			if c := a.parseClaims(r.Context(), tok); c != nil {
				r = r.WithContext(context.WithValue(r.Context(), claimsKey, c))
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) Admin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if c, ok := r.Context().Value(claimsKey).(*Claims); !ok || c.Role != "admin" {
			httpErr(w, 403, "دسترسی ممنوع")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func uid(r *http.Request) int64 { return r.Context().Value(claimsKey).(*Claims).UID }

func optUID(r *http.Request) int64 {
	if c, ok := r.Context().Value(claimsKey).(*Claims); ok {
		return c.UID
	}
	return 0
}

// startSession توکن می‌سازد، کوکی امن را می‌گذارد و برای کلاینت‌های غیرمرورگری توکن را هم در بدنه برمی‌گرداند.
func (a *App) startSession(w http.ResponseWriter, id int64, role string) {
	tok, err := a.makeToken(id, role)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.setSessionCookie(w, tok)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]string{"access_token": tok, "token_type": "bearer"})
}

func (a *App) Session(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	c, ok := r.Context().Value(claimsKey).(*Claims)
	if !ok {
		writeJSON(w, 200, map[string]any{"authenticated": false})
		return
	}
	// تمدید لغزان: اگر کمتر از ۷۲ ساعت به پایان مانده، کوکی تازه می‌شود
	if _, fromCookie := a.tokenFrom(r); fromCookie && c.ExpiresAt != nil && time.Until(c.ExpiresAt.Time) < 72*time.Hour {
		if tok, err := a.makeToken(c.UID, c.Role); err == nil {
			a.setSessionCookie(w, tok)
		}
	}
	writeJSON(w, 200, map[string]any{"authenticated": true, "role": c.Role})
}

func (a *App) Logout(w http.ResponseWriter, r *http.Request) {
	if c, ok := r.Context().Value(claimsKey).(*Claims); ok && c.ID != "" && c.ExpiresAt != nil {
		if ttl := time.Until(c.ExpiresAt.Time); ttl > 0 {
			a.RDB.Set(r.Context(), "revoked:"+c.ID, 1, ttl)
		}
	}
	a.clearSessionCookie(w)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type credsIn struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (a *App) Register(w http.ResponseWriter, r *http.Request) {
	var in credsIn
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Password) < 8 || in.Email == "" {
		httpErr(w, 400, "ایمیل و رمز عبور (حداقل ۸ کاراکتر) لازم است")
		return
	}
	hash, _ := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id`,
		strings.ToLower(in.Email), string(hash)).Scan(&id)
	if err != nil {
		var pe *pgconn.PgError
		if errors.As(err, &pe) && pe.Code == "23505" {
			httpErr(w, 409, "این ایمیل قبلاً ثبت شده")
			return
		}
		httpErr(w, 500, "خطای سرور")
		return
	}
	a.startSession(w, id, "user")
}

func (a *App) Login(w http.ResponseWriter, r *http.Request) {
	var in credsIn
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	if !a.rateLimit(r.Context(), "login:"+clientIP(r), 10, 10*time.Minute) {
		httpErr(w, 429, "تعداد تلاش‌ها زیاد است")
		return
	}
	var id int64
	var hash, role string
	err := a.DB.QueryRow(r.Context(), `SELECT id,password_hash,role FROM users WHERE email=$1`, strings.ToLower(in.Email)).Scan(&id, &hash, &role)
	if err != nil || bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		httpErr(w, 401, "ایمیل یا رمز عبور اشتباه است")
		return
	}
	a.startSession(w, id, role)
}
