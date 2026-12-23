package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

// clientIP آدرس واقعی بازدیدکننده است. X-Forwarded-For فقط وقتی پذیرفته می‌شود که خود اتصال از
// شبکه داخلی (Caddy یا سرویس web) آمده باشد؛ از راست به چپ اولین آدرس عمومی برداشته می‌شود.
func clientIP(r *http.Request) string {
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		peer = r.RemoteAddr
	}
	if !internalIP(net.ParseIP(peer)) {
		return peer
	}
	list := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	last := peer
	for i := len(list) - 1; i >= 0; i-- {
		ip := net.ParseIP(strings.TrimSpace(list[i]))
		if ip == nil {
			break
		}
		if !internalIP(ip) {
			return ip.String()
		}
		last = ip.String()
	}
	return last
}

func internalIP(ip net.IP) bool { return ip != nil && (ip.IsPrivate() || ip.IsLoopback()) }

// internalCall یعنی درخواست از خود سرورهای سایت (مثلاً رندر سمت سرور Next) آمده، نه از یک بازدیدکننده.
func internalCall(r *http.Request) bool {
	peer, _, _ := net.SplitHostPort(r.RemoteAddr)
	return internalIP(net.ParseIP(peer)) && r.Header.Get("X-Forwarded-For") == ""
}

// rateLimit اگر تعداد درخواست‌ها در بازه از limit بیشتر شود false برمی‌گرداند.
func (a *App) rateLimit(ctx context.Context, key string, limit int64, window time.Duration) bool {
	n, err := a.RDB.Incr(ctx, "rl:"+key).Result()
	if err != nil {
		return true
	}
	if n == 1 {
		a.RDB.Expire(ctx, "rl:"+key, window)
	}
	return n <= limit
}

// chat یک درخواست به API سازگار با OpenAI Chat Completions می‌فرستد.
func (a *App) chat(ctx context.Context, system, user string) (string, error) {
	if a.Cfg.AIBaseURL == "" {
		return "", fmt.Errorf("AI_BASE_URL تنظیم نشده")
	}
	body, _ := json.Marshal(map[string]any{
		"model": a.Cfg.AIChatModel, "temperature": 0.2,
		"messages": []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": user}},
	})
	req, _ := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(a.Cfg.AIBaseURL, "/")+"/chat/completions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if a.Cfg.AIKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.AIKey)
	}
	resp, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("ai %d", resp.StatusCode)
	}
	var out struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(b, &out) != nil || len(out.Choices) == 0 {
		return "", fmt.Errorf("پاسخ نامعتبر از AI")
	}
	return out.Choices[0].Message.Content, nil
}

// searchHits از Meilisearch نتایج خام را می‌گیرد.
func (a *App) searchHits(ctx context.Context, q string, limit int) ([]map[string]any, error) {
	body, _ := json.Marshal(map[string]any{"q": normFA(q), "limit": limit, "attributesToRetrieve": docFields})
	req, _ := http.NewRequestWithContext(ctx, "POST", a.Cfg.MeiliURL+"/indexes/media/search", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if a.Cfg.MeiliKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.Cfg.MeiliKey)
	}
	resp, err := meiliClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var res struct {
		Hits []map[string]any `json:"hits"`
	}
	b, _ := io.ReadAll(resp.Body)
	json.Unmarshal(b, &res)
	return res.Hits, nil
}

var httpClient = &http.Client{Timeout: 15 * time.Second}
