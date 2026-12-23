package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (a *App) zpBase() string {
	if a.Cfg.ZarinpalSandbox != "" {
		return "https://sandbox.zarinpal.com"
	}
	return "https://payment.zarinpal.com"
}

type zpResp struct {
	Data   json.RawMessage `json:"data"`
	Errors json.RawMessage `json:"errors"`
}

func (a *App) zpCall(path string, payload map[string]any) (code int, authority, refID string, err error) {
	payload["merchant_id"] = a.Cfg.ZarinpalMerchant
	b, _ := json.Marshal(payload)
	req, _ := http.NewRequest("POST", a.zpBase()+path, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return 0, "", "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var zr zpResp
	if json.Unmarshal(raw, &zr) != nil {
		return 0, "", "", fmt.Errorf("پاسخ نامعتبر از درگاه")
	}
	var d struct {
		Code      int             `json:"code"`
		Authority string          `json:"authority"`
		RefID     json.Number     `json:"ref_id"`
	}
	if json.Unmarshal(zr.Data, &d) != nil {
		return 0, "", "", fmt.Errorf("درگاه پرداخت خطا برگرداند: %s", string(zr.Errors))
	}
	return d.Code, d.Authority, d.RefID.String(), nil
}

// CreatePayment پرداخت سفارش یا محصول را شروع می‌کند (مبلغ به تومان).
func (a *App) CreatePayment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind  string `json:"kind"`
		RefID int64  `json:"ref_id"`
	}
	if !decode(r, &in) || in.RefID == 0 {
		httpErr(w, 400, "درخواست نامعتبر")
		return
	}
	if a.Cfg.ZarinpalMerchant == "" {
		httpErr(w, 503, "درگاه پرداخت تنظیم نشده است")
		return
	}
	ctx, u := r.Context(), uid(r)
	var amount int64
	var desc string
	switch in.Kind {
	case "order":
		var st string
		var price *int64
		if a.DB.QueryRow(ctx, `SELECT status,price FROM orders WHERE id=$1 AND user_id=$2`, in.RefID, u).Scan(&st, &price) != nil || price == nil || *price <= 0 || st == "paid" {
			httpErr(w, 400, "سفارش قابل پرداخت نیست")
			return
		}
		amount, desc = *price, fmt.Sprintf("سفارش شماره %d", in.RefID)
	case "product":
		var title string
		if a.DB.QueryRow(ctx, `SELECT price,title FROM products WHERE id=$1`, in.RefID).Scan(&amount, &title) != nil {
			httpErr(w, 404, "محصول یافت نشد")
			return
		}
		if amount == 0 {
			a.DB.Exec(ctx, `INSERT INTO purchases(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, u, in.RefID)
			writeJSON(w, 200, map[string]any{"free": true})
			return
		}
		desc = "خرید " + title
	default:
		httpErr(w, 400, "نوع پرداخت نامعتبر")
		return
	}
	var pidv int64
	if a.DB.QueryRow(ctx, `INSERT INTO payments(user_id,kind,ref_id,amount) VALUES($1,$2,$3,$4) RETURNING id`, u, in.Kind, in.RefID, amount).Scan(&pidv) != nil {
		httpErr(w, 500, "خطای سرور")
		return
	}
	code, authority, _, err := a.zpCall("/pg/v4/payment/request.json", map[string]any{
		"amount": amount, "currency": "IRT", "description": desc,
		"callback_url": fmt.Sprintf("%s/api/pay/callback?pid=%d", a.Cfg.APIURL, pidv),
	})
	if err != nil || code != 100 || authority == "" {
		a.DB.Exec(ctx, `UPDATE payments SET status='failed' WHERE id=$1`, pidv)
		httpErr(w, 502, "ایجاد پرداخت ناموفق بود")
		return
	}
	a.DB.Exec(ctx, `UPDATE payments SET authority=$2 WHERE id=$1`, pidv, authority)
	writeJSON(w, 200, map[string]any{"pay_url": a.zpBase() + "/pg/StartPay/" + authority, "payment_id": pidv})
}

// PayCallback بازگشت از درگاه: تأیید پرداخت و اعطای دسترسی.
func (a *App) PayCallback(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	pidv, _ := strconv.ParseInt(r.URL.Query().Get("pid"), 10, 64)
	authority := r.URL.Query().Get("Authority")
	back := func(status string) {
		http.Redirect(w, r, fmt.Sprintf("%s/payment/result?status=%s&pid=%d", a.Cfg.SiteURL, status, pidv), http.StatusFound)
	}
	var u, refID, amount int64
	var kind, stored string
	err := a.DB.QueryRow(ctx, `SELECT user_id,kind,ref_id,amount,COALESCE(authority,'') FROM payments WHERE id=$1 AND status='pending'`, pidv).Scan(&u, &kind, &refID, &amount, &stored)
	if err != nil || stored == "" || stored != authority {
		back("invalid")
		return
	}
	if r.URL.Query().Get("Status") != "OK" {
		a.DB.Exec(ctx, `UPDATE payments SET status='canceled' WHERE id=$1`, pidv)
		back("canceled")
		return
	}
	code, _, ref, err := a.zpCall("/pg/v4/payment/verify.json", map[string]any{"amount": amount, "authority": authority})
	if err != nil || (code != 100 && code != 101) {
		a.DB.Exec(ctx, `UPDATE payments SET status='failed' WHERE id=$1`, pidv)
		back("failed")
		return
	}
	tag, _ := a.DB.Exec(ctx, `UPDATE payments SET status='paid',ref_code=$2 WHERE id=$1 AND status='pending'`, pidv, ref)
	if tag.RowsAffected() == 1 {
		if kind == "product" {
			a.DB.Exec(ctx, `INSERT INTO purchases(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, u, refID)
		} else {
			a.DB.Exec(ctx, `UPDATE orders SET status='paid' WHERE id=$1`, refID)
		}
		a.notify(ctx, u, "payment_ok", map[string]any{"payment_id": pidv, "kind": kind})
	}
	back("ok")
}

// ProductDownload فایل محصول را فقط برای خریدار (یا محصول رایگان) ارسال می‌کند.
func (a *App) ProductDownload(w http.ResponseWriter, r *http.Request) {
	var id, price int64
	var file string
	if a.DB.QueryRow(r.Context(), `SELECT id,price,COALESCE(file_path,'') FROM products WHERE slug=$1`, chi.URLParam(r, "slug")).Scan(&id, &price, &file) != nil || file == "" {
		httpErr(w, 404, "یافت نشد")
		return
	}
	if price > 0 {
		var n int
		a.DB.QueryRow(r.Context(), `SELECT 1 FROM purchases WHERE user_id=$1 AND product_id=$2`, uid(r), id).Scan(&n)
		if n != 1 {
			httpErr(w, 403, "این محصول خریداری نشده است")
			return
		}
	}
	root, _ := filepath.Abs(filepath.Join(a.Cfg.MediaRoot, "products"))
	full, _ := filepath.Abs(filepath.Join(root, filepath.Clean("/"+file)))
	if !strings.HasPrefix(full, root+string(os.PathSeparator)) {
		httpErr(w, 400, "مسیر نامعتبر")
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="`+filepath.Base(full)+`"`)
	w.Header().Set("Cache-Control", "private, no-store")
	http.ServeFile(w, r, full)
}

