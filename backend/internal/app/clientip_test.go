package app

import (
	"net/http"
	"testing"
)

func TestClientIP(t *testing.T) {
	for _, c := range []struct{ peer, xff, want string }{
		{"203.0.113.5:1", "6.6.6.6", "203.0.113.5"},             // اتصال مستقیم: هدر جعلی نادیده
		{"172.18.0.5:1", "198.51.100.7", "198.51.100.7"},        // پشت Caddy
		{"172.18.0.5:1", "6.6.6.6, 198.51.100.7", "198.51.100.7"}, // مقدار جعلی سمت چپ
		{"127.0.0.1:1", "198.51.100.7, 10.0.0.2", "198.51.100.7"},
		{"172.18.0.5:1", "", "172.18.0.5"},
		{"172.18.0.5:1", "garbage", "172.18.0.5"},
	} {
		r := &http.Request{RemoteAddr: c.peer, Header: http.Header{}}
		if c.xff != "" {
			r.Header.Set("X-Forwarded-For", c.xff)
		}
		if got := clientIP(r); got != c.want {
			t.Errorf("peer=%s xff=%q: got %s want %s", c.peer, c.xff, got, c.want)
		}
	}
}
