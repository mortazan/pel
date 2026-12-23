package app

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var phoneRe = regexp.MustCompile(`^09\d{9}$`)

func normalizePhone(p string) string {
	var b strings.Builder
	for _, r := range p {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	s := b.String()
	switch {
	case strings.HasPrefix(s, "0098"):
		s = "0" + s[4:]
	case strings.HasPrefix(s, "98") && len(s) == 12:
		s = "0" + s[2:]
	case strings.HasPrefix(s, "9") && len(s) == 10:
		s = "0" + s
	}
	return s
}

func (a *App) otpHash(phone, code string) string {
	h := sha256.Sum256([]byte(code + "|" + phone + "|" + a.Cfg.JWTSecret))
	return hex.EncodeToString(h[:])
}

func (a *App) PhoneRequest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Phone string `json:"phone"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	phone := normalizePhone(in.Phone)
	if !phoneRe.MatchString(phone) {
		httpErr(w, 400, "شماره موبایل نامعتبر است")
		return
	}
	ctx := r.Context()
	if !a.rateLimit(ctx, "otp:phone:"+phone, 3, 10*time.Minute) || !a.rateLimit(ctx, "otp:ip:"+clientIP(r), 20, time.Hour) {
		httpErr(w, 429, "تعداد درخواست‌ها زیاد است؛ بعداً تلاش کنید")
		return
	}
	n, _ := rand.Int(rand.Reader, big.NewInt(1000000))
	code := fmt.Sprintf("%06d", n.Int64())
	a.RDB.Set(ctx, "otp:code:"+phone, a.otpHash(phone, code), 5*time.Minute)
	a.RDB.Del(ctx, "otp:try:"+phone)
	if a.Cfg.KavenegarKey != "" {
		q := url.Values{"receptor": {phone}, "token": {code}, "template": {a.Cfg.KavenegarTemplate}}
		resp, err := httpClient.Get("https://api.kavenegar.com/v1/" + a.Cfg.KavenegarKey + "/verify/lookup.json?" + q.Encode())
		if err != nil || resp.StatusCode != 200 {
			if resp != nil {
				resp.Body.Close()
			}
			httpErr(w, 502, "ارسال پیامک ناموفق بود")
			return
		}
		resp.Body.Close()
	} else if a.Cfg.DevOTP != "" {
		log.Printf("DEV OTP for %s: %s", phone, code)
	} else {
		httpErr(w, 503, "سرویس پیامک تنظیم نشده است")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) PhoneVerify(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Phone string `json:"phone"`
		Code  string `json:"code"`
	}
	if !decode(r, &in) {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	phone := normalizePhone(in.Phone)
	ctx := r.Context()
	tries, _ := a.RDB.Incr(ctx, "otp:try:"+phone).Result()
	a.RDB.Expire(ctx, "otp:try:"+phone, 5*time.Minute)
	if tries > 5 {
		httpErr(w, 429, "تعداد تلاش‌ها زیاد است")
		return
	}
	stored, err := a.RDB.Get(ctx, "otp:code:"+phone).Result()
	if err != nil || subtle.ConstantTimeCompare([]byte(stored), []byte(a.otpHash(phone, strings.TrimSpace(in.Code)))) != 1 {
		httpErr(w, 401, "کد نامعتبر یا منقضی شده است")
		return
	}
	a.RDB.Del(ctx, "otp:code:"+phone, "otp:try:"+phone)
	var id int64
	role := "user"
	err = a.DB.QueryRow(ctx, `SELECT id,role FROM users WHERE phone=$1`, phone).Scan(&id, &role)
	if err != nil {
		err = a.DB.QueryRow(ctx, `INSERT INTO users(email,password_hash,phone) VALUES($1,'!',$2) RETURNING id`, phone+"@phone.local", phone).Scan(&id)
		if err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
	}
	a.startSession(w, id, role)
}
