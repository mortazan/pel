package app

// تبدیل خودکار تصویرها به WebP برای کم کردن حجم.
//
// روند: تصویر JPG/PNG با ffmpeg (libwebp) به WebP تبدیل می‌شود، خروجی دوباره با ffprobe خوانده و ابعادش
// با اصل مقایسه می‌شود؛ فقط وقتی همه‌چیز درست بود و فایل تازه کوچک‌تر بود، فایل اصلی پاک می‌شود.
// اگر هر مرحله شکست بخورد، فایل اصلی دست‌نخورده می‌ماند (هیچ تصویری از دست نمی‌رود).
// GIF به‌عمد تبدیل نمی‌شود (ممکن است متحرک باشد).

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const webpQuality = "82"

var errWebPNotSmaller = errors.New("webp کوچک‌تر نشد")

// webpConvertible پسوندهایی که به WebP تبدیل می‌شوند
func webpConvertible(ext string) bool {
	switch strings.ToLower(ext) {
	case ".jpg", ".jpeg", ".png":
		return true
	}
	return false
}

// jpegOrientation مقدار Orientation در EXIF یک JPEG (۱ تا ۸؛ صفر یعنی ندارد)
func jpegOrientation(p string) int {
	f, err := os.Open(p)
	if err != nil {
		return 0
	}
	defer f.Close()
	b := make([]byte, 128<<10)
	n, _ := io.ReadFull(f, b)
	b = b[:n]
	if len(b) < 4 || b[0] != 0xff || b[1] != 0xd8 {
		return 0
	}
	i := 2
	for i+4 <= len(b) {
		if b[i] != 0xff {
			return 0
		}
		marker := b[i+1]
		if marker == 0xda || marker == 0xd9 { // شروع داده تصویر
			return 0
		}
		size := int(binary.BigEndian.Uint16(b[i+2:]))
		seg := i + 4
		end := i + 2 + size
		if size < 2 || end > len(b) {
			return 0
		}
		if marker == 0xe1 && end-seg > 14 && string(b[seg:seg+6]) == "Exif\x00\x00" {
			t := b[seg+6 : end]
			var bo binary.ByteOrder
			switch string(t[:2]) {
			case "II":
				bo = binary.LittleEndian
			case "MM":
				bo = binary.BigEndian
			default:
				return 0
			}
			off := int(bo.Uint32(t[4:]))
			if off+2 > len(t) {
				return 0
			}
			cnt := int(bo.Uint16(t[off:]))
			for k := 0; k < cnt; k++ {
				e := off + 2 + k*12
				if e+12 > len(t) {
					return 0
				}
				if bo.Uint16(t[e:]) == 0x0112 {
					v := int(bo.Uint16(t[e+8:]))
					if v >= 1 && v <= 8 {
						return v
					}
					return 0
				}
			}
			return 0
		}
		i = end
	}
	return 0
}

// orientFilter فیلتر ffmpeg برای چرخاندن عکس طبق EXIF (تا عکس‌های گوشی کج نشوند)
func orientFilter(o int) (string, bool) {
	switch o {
	case 2:
		return "hflip", false
	case 3:
		return "hflip,vflip", false
	case 4:
		return "vflip", false
	case 5:
		return "transpose=0", true
	case 6:
		return "transpose=1", true
	case 7:
		return "transpose=3", true
	case 8:
		return "transpose=2", true
	}
	return "", false
}

// imageDims ابعاد تصویر با ffprobe
func imageDims(ctx context.Context, p string) (int, int, string) {
	out, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,codec_name", "-of", "json", p).Output()
	if err != nil {
		return 0, 0, ""
	}
	var pr struct {
		Streams []struct {
			W     int    `json:"width"`
			H     int    `json:"height"`
			Codec string `json:"codec_name"`
		} `json:"streams"`
	}
	if json.Unmarshal(out, &pr) != nil || len(pr.Streams) == 0 {
		return 0, 0, ""
	}
	return pr.Streams[0].W, pr.Streams[0].H, pr.Streams[0].Codec
}

// encodeWebP تصویر src را در dst (که نباید وجود داشته باشد) به WebP می‌نویسد و درستی خروجی را بررسی می‌کند.
// فایل src دست نمی‌خورد.
func encodeWebP(src, dst string) (int64, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	w0, h0, _ := imageDims(ctx, src)
	if w0 <= 0 || h0 <= 0 {
		return 0, errors.New("تصویر اصلی خوانده نشد")
	}
	if w0 > 16383 || h0 > 16383 {
		return 0, errors.New("ابعاد تصویر برای WebP بیش از حد بزرگ است")
	}
	args := []string{"-y", "-loglevel", "error", "-noautorotate", "-i", src, "-frames:v", "1", "-an", "-map_metadata", "-1"}
	swap := false
	if ext := strings.ToLower(filepath.Ext(src)); ext == ".jpg" || ext == ".jpeg" {
		if vf, sw := orientFilter(jpegOrientation(src)); vf != "" {
			args = append(args, "-vf", vf)
			swap = sw
		}
	}
	tmp := dst + ".part"
	args = append(args, "-c:v", "libwebp", "-quality", webpQuality, "-compression_level", "5", "-f", "webp", tmp)
	os.Remove(tmp)
	if out, err := exec.CommandContext(ctx, "ffmpeg", args...).CombinedOutput(); err != nil {
		os.Remove(tmp)
		return 0, fmt.Errorf("ffmpeg: %v %s", err, strings.TrimSpace(string(out)))
	}
	// بررسی خروجی: باید WebP معتبر با همان ابعاد باشد
	w1, h1, codec := imageDims(ctx, tmp)
	if swap {
		w0, h0 = h0, w0
	}
	size := fileSize(tmp)
	if codec != "webp" || w1 != w0 || h1 != h0 || size <= 0 {
		os.Remove(tmp)
		return 0, errors.New("خروجی WebP معتبر نبود")
	}
	head := make([]byte, 12)
	if fh, err := os.Open(tmp); err == nil {
		io.ReadFull(fh, head)
		fh.Close()
	}
	if !libSniff(".webp", head) {
		os.Remove(tmp)
		return 0, errors.New("خروجی WebP معتبر نبود")
	}
	if err := os.Rename(tmp, dst); err != nil {
		os.Remove(tmp)
		return 0, err
	}
	return size, nil
}

// webpTarget مسیر آزاد برای نسخه WebP کنار فایل اصلی
func webpTarget(abs string) string {
	base := strings.TrimSuffix(abs, filepath.Ext(abs))
	p := base + ".webp"
	if _, err := os.Stat(p); err == nil {
		p = base + "-" + randHex(3) + ".webp"
	}
	return p
}

// replaceWithWebP فایل روی دیسک را به WebP تبدیل و فایل اصلی را حذف می‌کند.
// خروجی: مسیر تازه و حجم آن؛ در صورت خطا مسیر اصلی برمی‌گردد و فایل اصلی سر جایش است.
func replaceWithWebP(abs string) (string, int64, error) {
	if !webpConvertible(filepath.Ext(abs)) {
		return abs, fileSize(abs), errors.New("این نوع تصویر تبدیل نمی‌شود")
	}
	orig := fileSize(abs)
	dst := webpTarget(abs)
	size, err := encodeWebP(abs, dst)
	if err != nil {
		return abs, orig, err
	}
	if orig > 0 && size >= orig {
		os.Remove(dst)
		return abs, orig, errWebPNotSmaller
	}
	if err := os.Remove(abs); err != nil && !os.IsNotExist(err) {
		os.Remove(dst)
		return abs, orig, err
	}
	return dst, size, nil
}

// relSwap مسیر نسبی را با پسوند فایل تازه هم‌سان می‌کند
func relSwap(rel, oldAbs, newAbs string) string {
	return filepath.ToSlash(filepath.Join(filepath.Dir(rel), filepath.Base(newAbs)))
}

// libRefsExtra جاهای دیگری که آدرس تصویر ثبت می‌شود و باید هنگام تبدیل اصلاح شود
var libRefsExtra = [][2]string{{"media_covers", "url"}, {"images", "thumb_url"}}

// libToWebP یک فایل تصویری کتابخانه را به WebP تبدیل می‌کند و همه آدرس‌های ثبت‌شده در سایت را به‌روز می‌کند.
func (a *App) libToWebP(ctx context.Context, id int64) (LibFile, int64, error) {
	f, err := a.libFile(ctx, id)
	if err != nil {
		return f, 0, errors.New("فایل پیدا نشد")
	}
	if f.Kind != "image" || !webpConvertible(f.Ext) {
		return f, 0, errors.New("فقط تصویرهای JPG و PNG تبدیل می‌شوند")
	}
	if f.Locked {
		return f, 0, errors.New("این فایل قفل است")
	}
	abs, ok := a.libAbs(f.path)
	if !ok {
		return f, 0, errors.New("مسیر فایل نامعتبر است")
	}
	orig := fileSize(abs)
	if orig <= 0 {
		return f, 0, errors.New("فایل روی دیسک پیدا نشد")
	}
	dst := webpTarget(abs)
	size, err := encodeWebP(abs, dst)
	if err != nil {
		return f, 0, err
	}
	if size >= orig {
		os.Remove(dst)
		return f, 0, errWebPNotSmaller
	}
	newRel := relSwap(f.path, abs, dst)
	if _, err := a.DB.Exec(ctx, `UPDATE lib_files SET path=$2,ext='.webp',mime='image/webp',size=$3,updated_at=now() WHERE id=$1`, id, newRel, size); err != nil {
		os.Remove(dst)
		return f, 0, errors.New("خطای دیتابیس")
	}
	// آدرس‌ها در همه جاهایی که این تصویر استفاده شده عوض می‌شود
	oldS, newS := "/"+filepath.ToSlash(f.path), "/"+newRel
	cols := [][2]string{}
	for _, ref := range libRefs {
		cols = append(cols, [2]string{ref[0], ref[1]})
	}
	cols = append(cols, libRefsExtra...)
	for _, c := range cols {
		a.DB.Exec(ctx, fmt.Sprintf(`UPDATE %s SET %s=REPLACE(%s,$1,$2) WHERE %s LIKE $3`, c[0], c[1], c[1], c[1]), oldS, newS, "%"+oldS)
	}
	os.Remove(abs)
	a.libProbe(id, dst, "image")
	nf, _ := a.libFile(ctx, id)
	return nf, orig - size, nil
}

// LibWebP POST /admin/library/webp {files:[id...]} — تبدیل تصویرهای انتخاب‌شده به WebP
func (a *App) LibWebP(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Files []int64 `json:"files"`
	}
	if !decode(r, &in) || len(in.Files) == 0 || len(in.Files) > 500 {
		httpErr(w, 400, "فایلی انتخاب نشده است")
		return
	}
	type fail struct {
		ID    int64  `json:"id"`
		Error string `json:"error"`
	}
	out := struct {
		Converted int       `json:"converted"`
		Saved     int64     `json:"saved"`
		Skipped   int       `json:"skipped"`
		Failed    []fail    `json:"failed"`
		Files     []LibFile `json:"files"`
	}{Failed: []fail{}, Files: []LibFile{}}
	for _, id := range in.Files {
		f, saved, err := a.libToWebP(r.Context(), id)
		switch {
		case err == nil:
			out.Converted++
			out.Saved += saved
			out.Files = append(out.Files, f)
		case errors.Is(err, errWebPNotSmaller):
			out.Skipped++
		default:
			out.Failed = append(out.Failed, fail{id, err.Error()})
		}
	}
	if out.Converted > 0 {
		a.invalidateLists(r)
	}
	writeJSON(w, 200, out)
}
