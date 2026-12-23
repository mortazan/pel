package app

// مدیریت رسانه (کتابخانه فایل‌ها)، شبیه کتابخانه رسانه وردپرس.
//
// اصول امنیتی:
//   - همه مسیرها فقط برای مدیر است (میان‌افزار Admin) و درخواست‌های تغییردهنده هدر ضد CSRF می‌خواهند.
//   - کاربر هیچ‌وقت مسیر دیسک نمی‌دهد؛ همه چیز با شناسه عددی است و مسیر واقعی داخل MEDIA_ROOT بررسی می‌شود.
//   - نام فایل روی دیسک تصادفی و غیرقابل حدس است و با تغییر نام یا جابه‌جایی عوض نمی‌شود (آدرس‌ها نمی‌شکنند).
//   - فقط تصویرها در مسیر عمومی /media/library ذخیره می‌شوند؛ صوت، ویدئو و سند در private/ که از بیرون در دسترس نیست.
//   - نوع فایل با محتوای واقعی (magic bytes) بررسی می‌شود، نه فقط پسوند؛ SVG و HTML پذیرفته نمی‌شوند.
//   - دانلود و پیش‌نمایش با nosniff و CSP sandbox فرستاده می‌شود.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

const Schema23 = `
CREATE TABLE IF NOT EXISTS lib_folders (
  id BIGSERIAL PRIMARY KEY,
  parent_id BIGINT REFERENCES lib_folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_lib_folders_name ON lib_folders (COALESCE(parent_id,0), lower(name));
CREATE TABLE IF NOT EXISTS lib_files (
  id BIGSERIAL PRIMARY KEY,
  folder_id BIGINT REFERENCES lib_folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  public BOOLEAN NOT NULL DEFAULT false,
  locked BOOLEAN NOT NULL DEFAULT false,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  ext TEXT NOT NULL,
  size BIGINT NOT NULL DEFAULT 0,
  width INT, height INT, duration_sec INT,
  has_thumb BOOLEAN NOT NULL DEFAULT false,
  uploader_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_lib_files_folder ON lib_files (COALESCE(folder_id,0), created_at DESC);
CREATE INDEX IF NOT EXISTS ix_lib_files_kind ON lib_files (kind, created_at DESC);
`

type libType struct {
	kind, mime string
	public     bool
	max        int64
}

// نوع‌های مجاز؛ SVG/HTML/JS به‌عمد نیستند (خطر XSS)
var libTypes = map[string]libType{
	".jpg": {"image", "image/jpeg", true, 40 << 20}, ".jpeg": {"image", "image/jpeg", true, 40 << 20},
	".png": {"image", "image/png", true, 40 << 20}, ".webp": {"image", "image/webp", true, 40 << 20},
	".gif": {"image", "image/gif", true, 40 << 20},
	".mp3": {"audio", "audio/mpeg", false, maxUploadSize}, ".m4a": {"audio", "audio/mp4", false, maxUploadSize},
	".aac": {"audio", "audio/aac", false, maxUploadSize}, ".wav": {"audio", "audio/wav", false, maxUploadSize},
	".flac": {"audio", "audio/flac", false, maxUploadSize}, ".ogg": {"audio", "audio/ogg", false, maxUploadSize},
	".opus": {"audio", "audio/ogg", false, maxUploadSize},
	".mp4":  {"video", "video/mp4", false, maxUploadSize}, ".mov": {"video", "video/quicktime", false, maxUploadSize},
	".mkv": {"video", "video/x-matroska", false, maxUploadSize}, ".webm": {"video", "video/webm", false, maxUploadSize},
	".pdf": {"doc", "application/pdf", false, 200 << 20},
	".txt": {"text", "text/plain; charset=utf-8", false, 10 << 20}, ".lrc": {"text", "text/plain; charset=utf-8", false, 10 << 20},
	".srt": {"text", "text/plain; charset=utf-8", false, 10 << 20}, ".vtt": {"text", "text/vtt; charset=utf-8", false, 10 << 20},
}

// libSniff محتوای ابتدای فایل را با پسوند مقایسه می‌کند
func libSniff(ext string, head []byte) bool {
	has := func(off int, sig string) bool {
		return len(head) >= off+len(sig) && string(head[off:off+len(sig)]) == sig
	}
	switch ext {
	case ".jpg", ".jpeg":
		return has(0, "\xff\xd8\xff")
	case ".png":
		return has(0, "\x89PNG\r\n\x1a\n")
	case ".gif":
		return has(0, "GIF87a") || has(0, "GIF89a")
	case ".webp":
		return has(0, "RIFF") && has(8, "WEBP")
	case ".mp3":
		return has(0, "ID3") || (len(head) > 1 && head[0] == 0xff && head[1]&0xe0 == 0xe0)
	case ".aac":
		return has(0, "ID3") || (len(head) > 1 && head[0] == 0xff && head[1]&0xf0 == 0xf0)
	case ".m4a", ".mp4", ".mov":
		return has(4, "ftyp") || has(4, "moov") || has(4, "mdat") || has(4, "free") || has(4, "wide")
	case ".wav":
		return has(0, "RIFF") && has(8, "WAVE")
	case ".flac":
		return has(0, "fLaC") || has(0, "ID3")
	case ".ogg", ".opus":
		return has(0, "OggS")
	case ".mkv", ".webm":
		return has(0, "\x1a\x45\xdf\xa3")
	case ".pdf":
		return has(0, "%PDF-")
	case ".txt", ".lrc", ".srt", ".vtt":
		return validTextHead(head) && !bytes.Contains(head, []byte{0}) &&
			!bytes.Contains(bytes.ToLower(head), []byte("<script")) && !bytes.Contains(bytes.ToLower(head), []byte("<html"))
	}
	return false
}

// validTextHead متن UTF-8 معتبر؛ چند بایت آخر ممکن است وسط یک حرف بریده شده باشد
func validTextHead(b []byte) bool {
	for i := 0; i < 4 && len(b) > 0; i++ {
		if utf8.Valid(b) {
			return true
		}
		b = b[:len(b)-1]
	}
	return utf8.Valid(b)
}

// cleanName نام نمایشی امن: بدون جداکننده مسیر، کاراکتر کنترلی و نقطه‌های ابتدایی؛ حداکثر ۱۸۰ حرف
func cleanName(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '/' || r == '\\' || r == 0 || unicode.IsControl(r) || r == '<' || r == '>' || r == '"' || r == '|' || r == '?' || r == '*' || r == ':' {
			return -1
		}
		return r
	}, s)
	s = strings.TrimLeft(strings.TrimSpace(s), ".")
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 180 {
		s = string(r[:180])
	}
	return s
}

// libAbs مسیر واقعی را می‌سازد و مطمئن می‌شود داخل MEDIA_ROOT است
func (a *App) libAbs(rel string) (string, bool) {
	root, err := filepath.Abs(a.Cfg.MediaRoot)
	if err != nil || rel == "" || filepath.IsAbs(rel) {
		return "", false
	}
	p := filepath.Join(root, filepath.Clean("/"+rel))
	if r, err := filepath.Rel(root, p); err != nil || r == "." || strings.HasPrefix(r, "..") {
		return "", false
	}
	return p, true
}

func (a *App) libThumbPath(id int64) string {
	return filepath.Join(a.Cfg.MediaRoot, "private", "library-thumbs", strconv.FormatInt(id, 10)+".jpg")
}

type LibFile struct {
	ID        int64     `json:"id"`
	FolderID  *int64    `json:"folder_id"`
	Name      string    `json:"name"`
	Kind      string    `json:"kind"`
	Mime      string    `json:"mime"`
	Ext       string    `json:"ext"`
	Size      int64     `json:"size"`
	Width     *int      `json:"width"`
	Height    *int      `json:"height"`
	Duration  *int      `json:"duration_sec"`
	Public    bool      `json:"public"`
	Locked    bool      `json:"locked"`
	HasThumb  bool      `json:"has_thumb"`
	Alt       string    `json:"alt"`
	Title     string    `json:"title"`
	URL       string    `json:"url,omitempty"`
	Folder    string    `json:"folder,omitempty"`
	Uploader  string    `json:"uploader,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
	path      string
}

const libFileCols = `f.id,f.folder_id,f.name,f.kind,f.mime,f.ext,f.size,f.width,f.height,f.duration_sec,f.public,f.locked,f.has_thumb,
COALESCE(d.name,''),COALESCE(NULLIF(u.display_name,''),u.email,''),f.created_at,f.updated_at,f.path,f.alt,f.title`
const libFileFrom = ` FROM lib_files f LEFT JOIN lib_folders d ON d.id=f.folder_id LEFT JOIN users u ON u.id=f.uploader_id`

func (a *App) scanLibFile(row pgx.Row) (LibFile, error) {
	var f LibFile
	err := row.Scan(&f.ID, &f.FolderID, &f.Name, &f.Kind, &f.Mime, &f.Ext, &f.Size, &f.Width, &f.Height, &f.Duration, &f.Public, &f.Locked, &f.HasThumb,
		&f.Folder, &f.Uploader, &f.CreatedAt, &f.UpdatedAt, &f.path, &f.Alt, &f.Title)
	if err == nil && f.Public {
		f.URL = a.Cfg.MediaBaseURL + "/" + filepath.ToSlash(f.path)
	}
	return f, err
}

func (a *App) libFile(ctx context.Context, id int64) (LibFile, error) {
	return a.scanLibFile(a.DB.QueryRow(ctx, `SELECT `+libFileCols+libFileFrom+` WHERE f.id=$1`, id))
}

func optID(s string) *int64 {
	if n, err := strconv.ParseInt(s, 10, 64); err == nil && n > 0 {
		return &n
	}
	return nil
}

// LibList محتوای یک پوشه (یا نتیجه جستجو در کل کتابخانه)
// GET /admin/library?folder=&q=&kind=&sort=date|name|size|type&dir=asc|desc&offset=&limit=
func (a *App) LibList(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	ctx := r.Context()
	folder := optID(q.Get("folder"))
	search := strings.TrimSpace(q.Get("q"))
	kind := q.Get("kind")
	dir := "DESC"
	if q.Get("dir") == "asc" {
		dir = "ASC"
	}
	order := map[string]string{
		"name": "lower(f.name) " + dir + ", f.id DESC",
		"size": "f.size " + dir + ", f.id DESC",
		"type": "f.kind " + dir + ", f.ext " + dir + ", f.created_at DESC",
	}[q.Get("sort")]
	if order == "" {
		order = "f.created_at " + dir + ", f.id " + dir
	}
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 500 {
		limit = 120
	}
	offset, _ := strconv.Atoi(q.Get("offset"))
	if offset < 0 {
		offset = 0
	}

	where := []string{}
	args := []any{}
	add := func(cond string, v any) { args = append(args, v); where = append(where, fmt.Sprintf(cond, len(args))) }
	if search != "" {
		add("f.name ILIKE '%%'||$%d||'%%'", search)
	} else if folder != nil {
		add("f.folder_id=$%d", *folder)
	} else {
		where = append(where, "f.folder_id IS NULL")
	}
	if kind != "" && kind != "all" {
		kinds := strings.Split(kind, ",")
		add("f.kind = ANY($%d)", kinds)
	}
	cond := ""
	if len(where) > 0 {
		cond = " WHERE " + strings.Join(where, " AND ")
	}
	var total int64
	a.DB.QueryRow(ctx, `SELECT count(*) FROM lib_files f`+cond, args...).Scan(&total)
	rows, err := a.DB.Query(ctx, `SELECT `+libFileCols+libFileFrom+cond+` ORDER BY `+order+fmt.Sprintf(` LIMIT %d OFFSET %d`, limit, offset), args...)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	files := []LibFile{}
	for rows.Next() {
		if f, err := a.scanLibFile(rows); err == nil {
			files = append(files, f)
		}
	}
	rows.Close()

	// پوشه‌ها فقط در نمای پوشه (نه جستجو) و فقط در صفحه اول
	folders := []map[string]any{}
	if search == "" && offset == 0 {
		fo := map[string]string{"name": "lower(name) " + dir, "size": "bytes " + dir + ", lower(name)", "type": "lower(name)"}[q.Get("sort")]
		if fo == "" {
			fo = "created_at " + dir
		}
		var pcond string
		var pargs []any
		if folder != nil {
			pcond, pargs = "parent_id=$1", []any{*folder}
		} else {
			pcond = "parent_id IS NULL"
		}
		folders, _ = a.rowsJSON(ctx, `SELECT d.id,d.name,d.created_at,
(SELECT count(*) FROM lib_files WHERE folder_id=d.id) AS files,
(SELECT count(*) FROM lib_folders WHERE parent_id=d.id) AS folders,
(SELECT COALESCE(sum(size),0) FROM lib_files WHERE folder_id=d.id) AS bytes
FROM lib_folders d WHERE `+pcond+` ORDER BY `+fo, pargs...)
		if folders == nil {
			folders = []map[string]any{}
		}
	}
	crumbs := []map[string]any{}
	if folder != nil {
		crumbs, _ = a.rowsJSON(ctx, `WITH RECURSIVE up AS (
SELECT id,parent_id,name,0 AS depth FROM lib_folders WHERE id=$1
UNION ALL SELECT p.id,p.parent_id,p.name,up.depth+1 FROM lib_folders p JOIN up ON p.id=up.parent_id)
SELECT id,name FROM up ORDER BY depth DESC`, *folder)
		if len(crumbs) == 0 {
			httpErr(w, 404, "پوشه پیدا نشد")
			return
		}
	}
	var usage struct {
		Files int64 `json:"files"`
		Bytes int64 `json:"bytes"`
	}
	a.DB.QueryRow(ctx, `SELECT count(*),COALESCE(sum(size),0) FROM lib_files`).Scan(&usage.Files, &usage.Bytes)
	writeJSON(w, 200, map[string]any{"folders": folders, "files": files, "total": total, "crumbs": crumbs, "usage": usage})
}

// LibTree همه پوشه‌ها برای درخت کناری و پنجره «انتقال به…»
func (a *App) LibTree(w http.ResponseWriter, r *http.Request) {
	rows, err := a.rowsJSON(r.Context(), `SELECT d.id,d.parent_id,d.name,(SELECT count(*) FROM lib_files WHERE folder_id=d.id) AS files FROM lib_folders d ORDER BY lower(d.name)`)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	if rows == nil {
		rows = []map[string]any{}
	}
	writeJSON(w, 200, rows)
}

func (a *App) folderExists(ctx context.Context, id *int64) bool {
	if id == nil {
		return true
	}
	var ok bool
	a.DB.QueryRow(ctx, `SELECT true FROM lib_folders WHERE id=$1`, *id).Scan(&ok)
	return ok
}

func uniqueErr(err error) bool { return err != nil && strings.Contains(err.Error(), "23505") }

// LibCreateFolder POST /admin/library/folders {name,parent_id}
func (a *App) LibCreateFolder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name     string `json:"name"`
		ParentID *int64 `json:"parent_id"`
	}
	if !decode(r, &in) || cleanName(in.Name) == "" {
		httpErr(w, 400, "نام پوشه لازم است")
		return
	}
	if !a.folderExists(r.Context(), in.ParentID) {
		httpErr(w, 404, "پوشه مقصد پیدا نشد")
		return
	}
	var id int64
	err := a.DB.QueryRow(r.Context(), `INSERT INTO lib_folders(parent_id,name) VALUES($1,$2) RETURNING id`, in.ParentID, cleanName(in.Name)).Scan(&id)
	if uniqueErr(err) {
		httpErr(w, 409, "پوشه‌ای با همین نام اینجا وجود دارد")
		return
	}
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, map[string]any{"id": id})
}

// isDescendant آیا target خود folder یا یکی از زیرپوشه‌های آن است؟ (جلوگیری از حلقه)
func (a *App) isDescendant(ctx context.Context, folder int64, target *int64) bool {
	if target == nil {
		return false
	}
	var hit bool
	a.DB.QueryRow(ctx, `WITH RECURSIVE down AS (SELECT id FROM lib_folders WHERE id=$1
UNION ALL SELECT c.id FROM lib_folders c JOIN down ON c.parent_id=down.id) SELECT EXISTS(SELECT 1 FROM down WHERE id=$2)`, folder, *target).Scan(&hit)
	return hit
}

// LibUpdateFolder PUT /admin/library/folders/{id} {name}
func (a *App) LibUpdateFolder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
	}
	if !decode(r, &in) || cleanName(in.Name) == "" {
		httpErr(w, 400, "نام پوشه لازم است")
		return
	}
	tag, err := a.DB.Exec(r.Context(), `UPDATE lib_folders SET name=$2 WHERE id=$1`, pid(r, "id"), cleanName(in.Name))
	if uniqueErr(err) {
		httpErr(w, 409, "پوشه‌ای با همین نام اینجا وجود دارد")
		return
	}
	if err != nil || tag.RowsAffected() == 0 {
		httpErr(w, 404, "پوشه پیدا نشد")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// LibUpdateFile PUT /admin/library/files/{id} {name}؛ فقط نام نمایشی عوض می‌شود و آدرس فایل ثابت می‌ماند
func (a *App) LibUpdateFile(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name  *string `json:"name"`
		Alt   *string `json:"alt"`
		Title *string `json:"title"`
	}
	if !decode(r, &in) || (in.Name == nil && in.Alt == nil && in.Title == nil) {
		httpErr(w, 400, "درخواست نامعتبر است")
		return
	}
	sets, args := []string{"updated_at=now()"}, []any{pid(r, "id")}
	if in.Name != nil {
		n := cleanName(*in.Name)
		if n == "" {
			httpErr(w, 400, "نام فایل لازم است")
			return
		}
		args = append(args, n)
		sets = append(sets, fmt.Sprintf("name=$%d", len(args)))
	}
	if in.Alt != nil {
		args = append(args, cleanMeta(*in.Alt))
		sets = append(sets, fmt.Sprintf("alt=$%d", len(args)))
	}
	if in.Title != nil {
		args = append(args, cleanMeta(*in.Title))
		sets = append(sets, fmt.Sprintf("title=$%d", len(args)))
	}
	tag, err := a.DB.Exec(r.Context(), `UPDATE lib_files SET `+strings.Join(sets, ",")+` WHERE id=$1`, args...)
	if err != nil || tag.RowsAffected() == 0 {
		httpErr(w, 404, "فایل پیدا نشد")
		return
	}
	if in.Alt != nil || in.Title != nil {
		libMetaDrop()
	}
	f, _ := a.libFile(r.Context(), pid(r, "id"))
	writeJSON(w, 200, f)
}

// cleanMeta متن عنوان (alt) و راهنما (title) را یک‌خطی و محدود می‌کند.
func cleanMeta(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == 0 || r == '<' || r == '>' || (unicode.IsControl(r) && r != ' ') {
			return ' '
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 250 {
		s = string(r[:250])
	}
	return s
}

type libSel struct {
	Files   []int64 `json:"files"`
	Folders []int64 `json:"folders"`
	Target  *int64  `json:"target"`
	Force   bool    `json:"force"`
}

// LibMove POST /admin/library/move {files,folders,target}
func (a *App) LibMove(w http.ResponseWriter, r *http.Request) {
	var in libSel
	if !decode(r, &in) || len(in.Files)+len(in.Folders) == 0 || len(in.Files)+len(in.Folders) > 5000 {
		httpErr(w, 400, "چیزی انتخاب نشده است")
		return
	}
	ctx := r.Context()
	if !a.folderExists(ctx, in.Target) {
		httpErr(w, 404, "پوشه مقصد پیدا نشد")
		return
	}
	for _, f := range in.Folders {
		if a.isDescendant(ctx, f, in.Target) {
			httpErr(w, 400, "نمی‌توان پوشه را به داخل خودش یا زیرپوشه‌اش منتقل کرد")
			return
		}
	}
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(ctx)
	if len(in.Files) > 0 {
		if _, err := tx.Exec(ctx, `UPDATE lib_files SET folder_id=$2,updated_at=now() WHERE id=ANY($1)`, in.Files, in.Target); err != nil {
			httpErr(w, 500, "خطای سرور")
			return
		}
	}
	if len(in.Folders) > 0 {
		if _, err := tx.Exec(ctx, `UPDATE lib_folders SET parent_id=$2 WHERE id=ANY($1)`, in.Folders, in.Target); err != nil {
			if uniqueErr(err) {
				httpErr(w, 409, "در مقصد پوشه‌ای با همین نام وجود دارد")
				return
			}
			httpErr(w, 500, "خطای سرور")
			return
		}
	}
	if tx.Commit(ctx) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// libNewPath مسیر تصادفی تازه برای فایل
func libNewPath(public bool, ext string) string {
	base := "private/library"
	if public {
		base = "library"
	}
	return filepath.ToSlash(filepath.Join(base, time.Now().Format("2006/01"), randHex(12)+ext))
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(dst)
		return err
	}
	return out.Close()
}

// libCopyFile یک نسخه فیزیکی مستقل می‌سازد (حذف یکی روی دیگری اثر ندارد)
func (a *App) libCopyFile(ctx context.Context, id int64, target *int64, user int64) error {
	f, err := a.libFile(ctx, id)
	if err != nil {
		return err
	}
	src, ok := a.libAbs(f.path)
	if !ok {
		return errors.New("bad path")
	}
	rel := libNewPath(f.Public, f.Ext)
	dst, _ := a.libAbs(rel)
	if err := copyFile(src, dst); err != nil {
		return err
	}
	name := f.Name
	if f.FolderID != nil && target != nil && *f.FolderID == *target || f.FolderID == nil && target == nil {
		name = "کپی " + name
	}
	var nid int64
	err = a.DB.QueryRow(ctx, `INSERT INTO lib_files(folder_id,name,path,public,kind,mime,ext,size,width,height,duration_sec,uploader_id,alt,title)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, target, name, rel, f.Public, f.Kind, f.Mime, f.Ext, f.Size, f.Width, f.Height, f.Duration, user, f.Alt, f.Title).Scan(&nid)
	if err != nil {
		os.Remove(dst)
		return err
	}
	if f.HasThumb && copyFile(a.libThumbPath(f.ID), a.libThumbPath(nid)) == nil {
		a.DB.Exec(ctx, `UPDATE lib_files SET has_thumb=true WHERE id=$1`, nid)
	}
	return nil
}

func (a *App) libCopyFolder(ctx context.Context, id int64, target *int64, user int64, depth int) error {
	if depth > 30 {
		return errors.New("too deep")
	}
	var name string
	if a.DB.QueryRow(ctx, `SELECT name FROM lib_folders WHERE id=$1`, id).Scan(&name) != nil {
		return errors.New("not found")
	}
	var nid int64
	for i := 0; ; i++ {
		n := name
		if i == 1 {
			n = name + " (کپی)"
		} else if i > 1 {
			n = fmt.Sprintf("%s (کپی %d)", name, i)
		}
		err := a.DB.QueryRow(ctx, `INSERT INTO lib_folders(parent_id,name) VALUES($1,$2) RETURNING id`, target, n).Scan(&nid)
		if err == nil {
			break
		}
		if !uniqueErr(err) || i > 50 {
			return err
		}
	}
	ids := []int64{}
	rows, _ := a.DB.Query(ctx, `SELECT id FROM lib_files WHERE folder_id=$1`, id)
	for rows.Next() {
		var x int64
		rows.Scan(&x)
		ids = append(ids, x)
	}
	rows.Close()
	for _, x := range ids {
		if err := a.libCopyFile(ctx, x, &nid, user); err != nil {
			return err
		}
	}
	subs := []int64{}
	rows, _ = a.DB.Query(ctx, `SELECT id FROM lib_folders WHERE parent_id=$1`, id)
	for rows.Next() {
		var x int64
		rows.Scan(&x)
		subs = append(subs, x)
	}
	rows.Close()
	for _, x := range subs {
		if err := a.libCopyFolder(ctx, x, &nid, user, depth+1); err != nil {
			return err
		}
	}
	return nil
}

// LibCopy POST /admin/library/copy {files,folders,target}
func (a *App) LibCopy(w http.ResponseWriter, r *http.Request) {
	var in libSel
	if !decode(r, &in) || len(in.Files)+len(in.Folders) == 0 || len(in.Files)+len(in.Folders) > 1000 {
		httpErr(w, 400, "چیزی انتخاب نشده است")
		return
	}
	ctx := r.Context()
	if !a.folderExists(ctx, in.Target) {
		httpErr(w, 404, "پوشه مقصد پیدا نشد")
		return
	}
	for _, f := range in.Folders {
		if a.isDescendant(ctx, f, in.Target) {
			httpErr(w, 400, "نمی‌توان پوشه را داخل خودش کپی کرد")
			return
		}
	}
	for _, id := range in.Files {
		if err := a.libCopyFile(ctx, id, in.Target, uid(r)); err != nil {
			httpErr(w, 500, "کپی فایل ناموفق بود (فضای دیسک را بررسی کنید)")
			return
		}
	}
	for _, id := range in.Folders {
		if err := a.libCopyFolder(ctx, id, in.Target, uid(r), 0); err != nil {
			httpErr(w, 500, "کپی پوشه ناموفق بود")
			return
		}
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// جاهایی که آدرس فایل ممکن است ثبت شده باشد: [جدول، ستون، برچسب، ستون عنوان]
var libRefs = [][4]string{
	{"media", "cover_url", "کاور اثر", "title"},
	{"media_files", "cover_url", "کاور فایل اثر", "id::text"},
	{"artists", "avatar_url", "تصویر مداح/سخنران", "name"},
	{"poets", "avatar_url", "تصویر شاعر", "name"},
	{"hayats", "avatar_url", "تصویر هیئت", "name"},
	{"hayats", "cover_url", "کاور هیئت", "name"},
	{"categories", "image_url", "تصویر دسته", "name"},
	{"playlists", "cover_url", "کاور لیست پخش", "title"},
	{"smart_playlists", "cover_url", "کاور لیست هوشمند", "title"},
	{"page_items", "image_url", "تصویر برگه", "id::text"},
	{"images", "url", "گالری", "title"},
	{"reels", "cover_url", "کاور ریلز", "slug"},
	{"products", "preview_url", "پیش‌نمایش محصول", "title"},
}

type libUse struct {
	Label string `json:"label"`
	Title string `json:"title"`
}

// libUsage جاهایی که این فایل استفاده شده است
func (a *App) libUsage(ctx context.Context, rel string) []libUse {
	out := []libUse{}
	needle := "%/" + filepath.ToSlash(rel)
	for _, ref := range libRefs {
		rows, err := a.DB.Query(ctx, fmt.Sprintf(`SELECT COALESCE(%s,'')::text FROM %s WHERE %s LIKE $1 LIMIT 20`, ref[3], ref[0], ref[1]), needle)
		if err != nil {
			continue // جدول یا ستون در این نسخه نیست
		}
		for rows.Next() {
			var t string
			rows.Scan(&t)
			out = append(out, libUse{ref[2], t})
		}
		rows.Close()
	}
	return out
}

// LibDelete POST /admin/library/delete {files,folders,force}
// اگر فایلی در سایت استفاده شده باشد، بدون force=true حذف نمی‌شود و فهرست استفاده‌ها برمی‌گردد.
func (a *App) LibDelete(w http.ResponseWriter, r *http.Request) {
	var in libSel
	if !decode(r, &in) || len(in.Files)+len(in.Folders) == 0 {
		httpErr(w, 400, "چیزی انتخاب نشده است")
		return
	}
	ctx := r.Context()
	rows, err := a.DB.Query(ctx, `WITH RECURSIVE down AS (SELECT id FROM lib_folders WHERE id=ANY($2)
UNION ALL SELECT c.id FROM lib_folders c JOIN down ON c.parent_id=down.id)
SELECT id,path,locked,name FROM lib_files WHERE id=ANY($1) OR folder_id IN (SELECT id FROM down)`, in.Files, in.Folders)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	type item struct {
		id     int64
		path   string
		locked bool
		name   string
	}
	items := []item{}
	for rows.Next() {
		var it item
		rows.Scan(&it.id, &it.path, &it.locked, &it.name)
		items = append(items, it)
	}
	rows.Close()
	for _, it := range items {
		if it.locked {
			httpErr(w, 409, "«"+it.name+"» فایل اصلی یک اثر است و از اینجا حذف نمی‌شود")
			return
		}
	}
	if !in.Force {
		used := []map[string]any{}
		for _, it := range items {
			if u := a.libUsage(ctx, it.path); len(u) > 0 {
				used = append(used, map[string]any{"id": it.id, "name": it.name, "usage": u})
			}
			if len(used) >= 20 {
				break
			}
		}
		if len(used) > 0 {
			writeJSON(w, 409, map[string]any{"error": "بعضی فایل‌ها در سایت استفاده شده‌اند", "in_use": used})
			return
		}
	}
	ids := make([]int64, 0, len(items))
	for _, it := range items {
		ids = append(ids, it.id)
	}
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	defer tx.Rollback(ctx)
	tx.Exec(ctx, `DELETE FROM lib_files WHERE id=ANY($1)`, ids)
	tx.Exec(ctx, `DELETE FROM lib_folders WHERE id=ANY($1)`, in.Folders)
	if tx.Commit(ctx) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	for _, it := range items {
		if p, ok := a.libAbs(it.path); ok {
			os.Remove(p)
		}
		os.Remove(a.libThumbPath(it.id))
	}
	writeJSON(w, 200, map[string]any{"ok": true, "deleted": len(items)})
}

// LibGetFile جزئیات یک فایل با فهرست جاهای استفاده
func (a *App) LibGetFile(w http.ResponseWriter, r *http.Request) {
	f, err := a.libFile(r.Context(), pid(r, "id"))
	if err != nil {
		httpErr(w, 404, "فایل پیدا نشد")
		return
	}
	writeJSON(w, 200, map[string]any{"file": f, "usage": a.libUsage(r.Context(), f.path)})
}

func contentDisposition(kind, name string) string {
	ascii := strings.Map(func(r rune) rune {
		if r < 32 || r > 126 || r == '"' || r == '\\' {
			return '_'
		}
		return r
	}, name)
	return fmt.Sprintf(`%s; filename="%s"; filename*=UTF-8''%s`, kind, ascii, url.PathEscape(name))
}

func (f LibFile) downloadName() string {
	n := f.Name
	if !strings.EqualFold(filepath.Ext(n), f.Ext) {
		n += f.Ext
	}
	return n
}

// LibRaw دانلود (پیش‌فرض) یا پیش‌نمایش داخل صفحه (?inline=1) با پشتیبانی Range
func (a *App) LibRaw(w http.ResponseWriter, r *http.Request) {
	f, err := a.libFile(r.Context(), pid(r, "id"))
	if err != nil {
		httpErr(w, 404, "فایل پیدا نشد")
		return
	}
	p, ok := a.libAbs(f.path)
	if !ok {
		httpErr(w, 404, "فایل پیدا نشد")
		return
	}
	fh, err := os.Open(p)
	if err != nil {
		httpErr(w, 404, "فایل روی دیسک پیدا نشد")
		return
	}
	defer fh.Close()
	st, _ := fh.Stat()
	h := w.Header()
	h.Set("Content-Type", f.Mime)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox")
	h.Set("Cache-Control", "private, max-age=3600")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	disp := "attachment"
	if r.URL.Query().Get("inline") == "1" && f.Kind != "doc" {
		disp = "inline"
	}
	h.Set("Content-Disposition", contentDisposition(disp, f.downloadName()))
	http.ServeContent(w, r, "", st.ModTime(), fh)
}

// LibThumb بندانگشتی کوچک (برای تصویر، ویدئو و صوتِ کاوردار)
func (a *App) LibThumb(w http.ResponseWriter, r *http.Request) {
	id := pid(r, "id")
	fh, err := os.Open(a.libThumbPath(id))
	if err != nil {
		httpErr(w, 404, "بندانگشتی ندارد")
		return
	}
	defer fh.Close()
	st, _ := fh.Stat()
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=604800")
	http.ServeContent(w, r, "", st.ModTime(), fh)
}

// libProbe ابعاد، مدت و بندانگشتی را با ffprobe/ffmpeg می‌سازد (بی‌صدا شکست می‌خورد)
func (a *App) libProbe(id int64, abs, kind string) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	var width, height, dur *int
	if out, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-show_entries", "stream=width,height,codec_type:format=duration", "-of", "json", abs).Output(); err == nil {
		var pr struct {
			Streams []struct {
				Width  int    `json:"width"`
				Height int    `json:"height"`
				Type   string `json:"codec_type"`
			} `json:"streams"`
			Format struct {
				Duration string `json:"duration"`
			} `json:"format"`
		}
		if json.Unmarshal(out, &pr) == nil {
			for _, s := range pr.Streams {
				if s.Type == "video" && s.Width > 0 {
					wd, ht := s.Width, s.Height
					width, height = &wd, &ht
					break
				}
			}
			if d, err := strconv.ParseFloat(pr.Format.Duration, 64); err == nil && d > 0 && kind != "image" {
				x := int(d + .5)
				dur = &x
			}
		}
	}
	thumb := false
	if kind == "image" || kind == "video" || kind == "audio" {
		tp := a.libThumbPath(id)
		os.MkdirAll(filepath.Dir(tp), 0o755)
		args := []string{"-y", "-loglevel", "error"}
		if kind == "video" {
			args = append(args, "-ss", "1")
		}
		args = append(args, "-i", abs, "-frames:v", "1", "-an", "-vf", "scale='min(480,iw)':-2", "-q:v", "4", tp)
		if exec.CommandContext(ctx, "ffmpeg", args...).Run() == nil && fileSize(tp) > 0 {
			thumb = true
		} else if kind == "video" {
			args[4] = "0"
			thumb = exec.CommandContext(ctx, "ffmpeg", args...).Run() == nil && fileSize(tp) > 0
		}
	}
	a.DB.Exec(context.Background(), `UPDATE lib_files SET width=$2,height=$3,duration_sec=$4,has_thumb=$5 WHERE id=$1`, id, width, height, dur, thumb)
}

// LibUpload POST /admin/library/files (چندبخشی؛ معمولاً از راه آپلود تکه‌تکه با X-Upload-Id)
// فیلدها: folder_id (اختیاری)، file
func (a *App) LibUpload(w http.ResponseWriter, r *http.Request) {
	mr, err := r.MultipartReader()
	if err != nil {
		httpErr(w, 400, "درخواست multipart لازم است")
		return
	}
	ctx := r.Context()
	var folder *int64
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			httpErr(w, 400, "خطا در خواندن فرم")
			return
		}
		if part.FileName() == "" {
			b, _ := io.ReadAll(io.LimitReader(part, 64))
			if part.FormName() == "folder_id" {
				folder = optID(strings.TrimSpace(string(b)))
			}
			continue
		}
		if !a.folderExists(ctx, folder) {
			httpErr(w, 404, "پوشه مقصد پیدا نشد")
			return
		}
		orig := filepath.Base(part.FileName())
		ext := strings.ToLower(filepath.Ext(orig))
		t, ok := libTypes[ext]
		if !ok {
			httpErr(w, 400, "این نوع فایل مجاز نیست: "+ext)
			return
		}
		head := make([]byte, 512)
		n, _ := io.ReadFull(part, head)
		head = head[:n]
		if n == 0 || !libSniff(ext, head) {
			httpErr(w, 400, "محتوای فایل با پسوند «"+ext+"» جور نیست")
			return
		}
		rel := libNewPath(t.public, ext)
		abs, _ := a.libAbs(rel)
		if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		out, err := os.OpenFile(abs, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err != nil {
			httpErr(w, 500, "خطای ذخیره فایل")
			return
		}
		size, err := io.Copy(out, io.LimitReader(io.MultiReader(bytes.NewReader(head), part), t.max+1))
		out.Close()
		if err != nil || size > t.max {
			os.Remove(abs)
			if size > t.max {
				httpErr(w, 413, "حجم فایل از سقف مجاز این نوع بیشتر است")
			} else {
				httpErr(w, 507, "ذخیره روی دیسک ناموفق بود")
			}
			return
		}
		name := cleanName(strings.TrimSuffix(orig, filepath.Ext(orig)))
		if name == "" {
			name = "فایل"
		}
		// تصویر JPG/PNG بلافاصله به WebP تبدیل می‌شود و اصل پس از بررسی خروجی حذف می‌شود
		if t.kind == "image" && webpConvertible(ext) {
			if nabs, nsize, err := replaceWithWebP(abs); err == nil {
				rel = relSwap(rel, abs, nabs)
				abs, size, ext = nabs, nsize, ".webp"
				t.mime = "image/webp"
			}
		}
		var id int64
		if err := a.DB.QueryRow(ctx, `INSERT INTO lib_files(folder_id,name,path,public,kind,mime,ext,size,uploader_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
			folder, name, rel, t.public, t.kind, t.mime, ext, size, uid(r)).Scan(&id); err != nil {
			os.Remove(abs)
			httpErr(w, 500, "خطای دیتابیس")
			return
		}
		if t.kind == "image" || t.kind == "video" || t.kind == "audio" {
			a.libProbe(id, abs, t.kind) // معمولاً کمتر از یک ثانیه
		}
		f, _ := a.libFile(ctx, id)
		writeJSON(w, 200, f)
		return
	}
	httpErr(w, 400, "فایلی فرستاده نشد")
}

// LibImport فایل‌های موجود سایت (تصاویر برگه‌ها و گالری، فایل‌های اصلی آثار) را در کتابخانه ثبت می‌کند؛
// فایل‌ها جابه‌جا نمی‌شوند. فایل‌های اصلی آثار «قفل» هستند تا از اینجا حذف نشوند.
func (a *App) LibImport(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	type src struct {
		dir, folder string
		locked      bool
	}
	srcs := []src{{"pages", "تصاویر برگه‌ها", false}, {"gallery", "گالری", false}, {"src", "فایل‌های اصلی آثار", true}}
	added := 0
	for _, s := range srcs {
		root := filepath.Join(a.Cfg.MediaRoot, s.dir)
		entries, err := os.ReadDir(root)
		if err != nil {
			continue
		}
		var fid int64
		if err := a.DB.QueryRow(ctx, `INSERT INTO lib_folders(parent_id,name) VALUES(NULL,$1)
ON CONFLICT (COALESCE(parent_id,0), lower(name)) DO UPDATE SET name=EXCLUDED.name RETURNING id`, s.folder).Scan(&fid); err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() || strings.HasPrefix(e.Name(), ".") || strings.HasPrefix(e.Name(), "tmp-") || strings.Contains(e.Name(), "-thumb.") {
				continue
			}
			ext := strings.ToLower(filepath.Ext(e.Name()))
			t, ok := libTypes[ext]
			if !ok {
				continue
			}
			info, err := e.Info()
			if err != nil {
				continue
			}
			rel := filepath.ToSlash(filepath.Join(s.dir, e.Name()))
			public := t.public && s.dir != "src"
			name := cleanName(strings.TrimSuffix(e.Name(), filepath.Ext(e.Name())))
			var id int64
			err = a.DB.QueryRow(ctx, `INSERT INTO lib_files(folder_id,name,path,public,locked,kind,mime,ext,size,created_at,updated_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) ON CONFLICT (path) DO NOTHING RETURNING id`,
				fid, name, rel, public, s.locked, t.kind, t.mime, ext, info.Size(), info.ModTime()).Scan(&id)
			if err == nil {
				added++
				if abs, ok := a.libAbs(rel); ok && t.kind == "image" {
					a.libProbe(id, abs, t.kind)
				} else if ok && (t.kind == "video" || t.kind == "audio") {
					go a.libProbe(id, abs, t.kind)
				}
			}
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "added": added})
}

// libOpenForMedia فایل کتابخانه را برای ساخت اثر یا جایگزینی فایل باز می‌کند (فقط صوت و ویدئو)
func (a *App) libOpenForMedia(ctx context.Context, id int64) (*os.File, string, error) {
	f, err := a.libFile(ctx, id)
	if err != nil {
		return nil, "", err
	}
	if f.Kind != "audio" && f.Kind != "video" {
		return nil, "", errors.New("kind")
	}
	p, ok := a.libAbs(f.path)
	if !ok {
		return nil, "", errors.New("path")
	}
	fh, err := os.Open(p)
	return fh, f.downloadName(), err
}

// PrivateMediaPath مسیرهایی زیر /media که نباید عمومی باشند (همین فهرست در Caddyfile هم هست)
func PrivateMediaPath(p string) bool {
	c := path.Clean("/" + strings.TrimPrefix(p, "/media"))
	for _, d := range []string{"/private", "/src", "/uploads"} {
		if c == d || strings.HasPrefix(c, d+"/") {
			return true
		}
	}
	return false
}
