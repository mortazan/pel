package app

import (
	"hash/fnv"
	"net/http"
	"sync"
	"time"
)

const tagTTL = 5 * time.Minute

var buildLocks [64]sync.Mutex

// cachedOnce مثل cached است، ولی وقتی کلید در کش نیست فقط یک درخواست پرس‌وجوی سنگین را اجرا می‌کند
// و بقیه منتظر نتیجه همان می‌مانند.
func (a *App) cachedOnce(w http.ResponseWriter, r *http.Request, ttl time.Duration, build func() (any, int)) {
	if n, err := a.RDB.Exists(r.Context(), "c:"+r.URL.RequestURI()).Result(); err != nil || n == 0 {
		h := fnv.New32a()
		h.Write([]byte(r.URL.RequestURI()))
		l := &buildLocks[h.Sum32()%uint32(len(buildLocks))]
		l.Lock()
		defer l.Unlock()
	}
	a.cached(w, r, ttl, build)
}

// TagsChanged پس از هر تغییر موفق در برچسب‌ها کش عمومی برچسب‌ها را پاک می‌کند.
func (a *App) TagsChanged(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rec := &statusRec{ResponseWriter: w, code: 200}
		next(rec, r)
		if rec.code < 300 {
			ctx := r.Context()
			it := a.RDB.Scan(ctx, 0, "c:/api/tags*", 500).Iterator()
			for it.Next(ctx) {
				a.RDB.Del(ctx, it.Val())
			}
		}
	}
}
