package app

// آپلود تکه‌تکه و قابل ادامه.
// مرورگر فایل را در تکه‌های کوچک می‌فرستد و هر بایتی که برسد روی دیسک می‌ماند؛ اگر اتصال قطع شود
// یا گیر کند، از همان نقطه ادامه می‌دهد. پس از کامل شدن، درخواست نهایی با سرآیند X-Upload-Id
// فایل کامل‌شده را به همان هندلرهای آپلود معمولی می‌دهد.

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	maxUploadSize = 50 << 30 // ۵۰ گیگابایت
	uploadKeep    = 72 * time.Hour
)

var (
	uploadIDRe = regexp.MustCompile(`^[0-9a-f]{64}$`)
	uploadMu   sync.Mutex
	uploadGen  = map[string]uint64{} // تازه‌ترین درخواستِ هر آپلود؛ درخواست گیرکرده قبلی دیگر چیزی نمی‌نویسد
)

func (a *App) uploadPath(id string) string {
	return filepath.Join(a.Cfg.MediaRoot, "uploads", id+".part")
}

func fileSize(p string) int64 {
	if st, err := os.Stat(p); err == nil {
		return st.Size()
	}
	return 0
}

// UploadStart شناسه آپلود و تعداد بایت‌هایی را که قبلاً رسیده برمی‌گرداند.
func (a *App) UploadStart(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name    string `json:"name"`
		Key     string `json:"key"`
		Size    int64  `json:"size"`
		Purpose string `json:"purpose"`
	}
	if !decode(r, &in) || in.Key == "" || in.Size <= 0 || in.Size > maxUploadSize {
		httpErr(w, 400, "مشخصات فایل نامعتبر است")
		return
	}
	if ext := strings.ToLower(filepath.Ext(in.Name)); in.Purpose == "library" {
		if _, ok := libTypes[ext]; !ok {
			httpErr(w, 400, "این نوع فایل مجاز نیست: "+ext)
			return
		}
	} else if !allowedExt[ext] {
		httpErr(w, 400, "فرمت پشتیبانی نمی‌شود: "+ext)
		return
	}
	dir := filepath.Join(a.Cfg.MediaRoot, "uploads")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		httpErr(w, 500, "خطای ذخیره فایل")
		return
	}
	// آپلودهای رهاشده پس از چند روز پاک می‌شوند
	if old, err := os.ReadDir(dir); err == nil {
		for _, e := range old {
			if st, err := e.Info(); err == nil && time.Since(st.ModTime()) > uploadKeep {
				os.Remove(filepath.Join(dir, e.Name()))
			}
		}
	}
	// شناسه با کلید سرور ساخته می‌شود تا قابل حدس زدن نباشد
	h := hmac.New(sha256.New, []byte(a.Cfg.JWTSecret))
	fmt.Fprintf(h, "upload|%d|%d|%s", uid(r), in.Size, in.Key)
	id := hex.EncodeToString(h.Sum(nil))
	offset := fileSize(a.uploadPath(id))
	if offset > in.Size {
		os.Remove(a.uploadPath(id))
		offset = 0
	}
	writeJSON(w, 200, map[string]any{"id": id, "offset": offset})
}

// UploadChunk یک تکه را از جایگاه offset به فایل اضافه می‌کند.
func (a *App) UploadChunk(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	offset, err := strconv.ParseInt(r.URL.Query().Get("offset"), 10, 64)
	if !uploadIDRe.MatchString(id) || err != nil || offset < 0 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	p := a.uploadPath(id)

	uploadMu.Lock()
	if have := fileSize(p); have != offset {
		uploadMu.Unlock()
		writeJSON(w, 409, map[string]any{"offset": have})
		return
	}
	uploadGen[id]++
	gen := uploadGen[id]
	uploadMu.Unlock()

	body := http.MaxBytesReader(w, r.Body, 16<<20)
	buf := make([]byte, 32<<10)
	for {
		n, rerr := body.Read(buf)
		if n > 0 {
			uploadMu.Lock()
			if uploadGen[id] != gen {
				uploadMu.Unlock()
				httpErr(w, 409, "درخواست تازه‌تری جایگزین شد")
				return
			}
			f, err := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
			if err == nil {
				_, err = f.Write(buf[:n])
				if cerr := f.Close(); err == nil {
					err = cerr
				}
			}
			uploadMu.Unlock()
			if err != nil {
				httpErr(w, 507, "ذخیره روی دیسک سرور ناموفق بود (فضای دیسک را بررسی کنید).")
				return
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			httpErr(w, 400, "تکه ناقص رسید")
			return
		}
	}
	writeJSON(w, 200, map[string]any{"offset": fileSize(p)})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(c int) { s.status = c; s.ResponseWriter.WriteHeader(c) }

// Chunked اگر درخواست به فایلِ تکه‌تکه‌آپلودشده اشاره کند، آن را مانند یک فرم multipart معمولی به هندلر می‌دهد.
func (a *App) Chunked(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Upload-Id")
		libID := optID(r.Header.Get("X-Library-File"))
		if id == "" && libID == nil {
			next(w, r)
			return
		}
		var f *os.File
		var name string
		if libID != nil {
			// فایلی که از «مدیریت رسانه» انتخاب شده؛ فایل کتابخانه دست‌نخورده می‌ماند و هندلر نسخه خودش را می‌سازد
			lf, n, err := a.libOpenForMedia(r.Context(), *libID)
			if err != nil {
				httpErr(w, 400, "فایل انتخاب‌شده از کتابخانه پیدا نشد یا صوت/ویدئو نیست.")
				return
			}
			f, name, id = lf, n, ""
		} else {
			name, _ = url.QueryUnescape(r.Header.Get("X-Upload-Name"))
			size, _ := strconv.ParseInt(r.Header.Get("X-Upload-Size"), 10, 64)
			if !uploadIDRe.MatchString(id) || name == "" || size <= 0 || fileSize(a.uploadPath(id)) != size {
				httpErr(w, 400, "فایل آپلودشده کامل نیست؛ دوباره تلاش کنید.")
				return
			}
			var err error
			if f, err = os.Open(a.uploadPath(id)); err != nil {
				httpErr(w, 500, "خطای ذخیره فایل")
				return
			}
		}
		defer f.Close()
		orig, err := r.MultipartReader()
		if err != nil {
			httpErr(w, 400, "درخواست multipart لازم است")
			return
		}
		pr, pw := io.Pipe()
		defer pr.Close()
		mw := multipart.NewWriter(pw)
		done := make(chan struct{})
		go func() {
			defer close(done)
			err := func() error {
				for {
					part, err := orig.NextPart()
					if err == io.EOF {
						break
					}
					if err != nil {
						return err
					}
					if part.FileName() != "" {
						continue
					}
					dst, err := mw.CreateFormField(part.FormName())
					if err != nil {
						return err
					}
					if _, err := io.Copy(dst, io.LimitReader(part, 1<<20)); err != nil {
						return err
					}
				}
				dst, err := mw.CreateFormFile("file", filepath.Base(name))
				if err != nil {
					return err
				}
				if _, err := io.Copy(dst, f); err != nil {
					return err
				}
				return mw.Close()
			}()
			pw.CloseWithError(err)
		}()
		req := r.Clone(r.Context())
		req.Body = pr
		req.MultipartForm, req.PostForm, req.Form = nil, nil, nil
		req.Header.Set("Content-Type", mw.FormDataContentType())
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next(sw, req)
		pr.Close()
		<-done
		if sw.status < 300 && id != "" {
			os.Remove(a.uploadPath(id))
			uploadMu.Lock()
			delete(uploadGen, id)
			uploadMu.Unlock()
		}
	}
}
