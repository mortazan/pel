package app

import (
	"os"
	"strconv"
)

type Config struct {
	Addr, DatabaseURL, RedisURL, JWTSecret      string
	MediaRoot, MediaBaseURL, MeiliURL, MeiliKey string
	AdminEmail, AdminPassword                   string
	SiteURL, LiveHLSBase                        string
	TelegramToken, TelegramChat                 string
	AIBaseURL, AIKey, AIModel, AILang           string
	AIChatModel, APIURL                         string
	CookieSecure, CookieDomain                  string
	JWTHours                                    int
	KavenegarKey, KavenegarTemplate             string
	ZarinpalMerchant, ZarinpalSandbox, DevOTP   string
}

func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

func LoadConfig() Config {
	hours, _ := strconv.Atoi(env("JWT_HOURS", "168"))
	return Config{
		JWTHours:      hours,
		CookieSecure:  env("COOKIE_SECURE", ""),
		CookieDomain:  env("COOKIE_DOMAIN", ""),
		Addr:          env("ADDR", ":8000"),
		DatabaseURL:   env("DATABASE_URL", "postgres://plan3:plan3@localhost:5432/plan3?sslmode=disable"),
		RedisURL:      env("REDIS_URL", "redis://localhost:6379/0"),
		JWTSecret:     env("JWT_SECRET", "dev-secret-change-me"),
		MediaRoot:     env("MEDIA_ROOT", "./media"),
		MediaBaseURL:  env("MEDIA_BASE_URL", "http://localhost:8000/media"),
		MeiliURL:      env("MEILI_URL", "http://localhost:7700"),
		MeiliKey:      env("MEILI_KEY", ""),
		AdminEmail:    env("ADMIN_EMAIL", ""),
		AdminPassword: env("ADMIN_PASSWORD", ""),
		SiteURL:       env("SITE_URL", "http://localhost:3000"),
		LiveHLSBase:   env("LIVE_HLS_BASE", "http://localhost:8080"),
		TelegramToken: env("TELEGRAM_BOT_TOKEN", ""),
		TelegramChat:  env("TELEGRAM_CHAT_ID", ""),
		AIBaseURL:     env("AI_BASE_URL", ""),
		AIKey:         env("AI_API_KEY", ""),
		AIModel:       env("AI_MODEL", "whisper-1"),
		AILang:        env("AI_LANG", "fa"),
		AIChatModel:   env("AI_CHAT_MODEL", "gpt-4o-mini"),
		APIURL:        env("API_URL", "http://localhost:8000"),
		KavenegarKey:  env("KAVENEGAR_KEY", ""),
		KavenegarTemplate: env("KAVENEGAR_TEMPLATE", "login"),
		ZarinpalMerchant:  env("ZARINPAL_MERCHANT", ""),
		ZarinpalSandbox:   env("ZARINPAL_SANDBOX", ""),
		DevOTP:            env("DEV_OTP_LOG", ""),
	}
}
