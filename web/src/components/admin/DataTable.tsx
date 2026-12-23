"use client";

// جدول سمت سرور پنل: مرتب‌سازی با کلیک روی ستون، صفحه‌بندی، تعداد در صفحه، جست‌وجو و خروجی اکسل و PDF.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { aGet, STATUS_FA } from "@/lib/admin";
import { fmtDur } from "@/lib/format";
import Icon from "@/components/Icon";
import { Badge } from "./ui";

export type Col = { key: string; label: string; num: boolean; export: boolean };
export type Row = Record<string, any>;
type Res = { rows: Row[]; total: number; page: number; size: number; sort: string; dir: "asc" | "desc"; cols: Col[]; title: string };

type Props = {
  t: "media" | "artists" | "categories" | "poets" | "tags" | "hayats" | "playlists" | "cats" | "events" | "users" | "comments" | "reels";
  params?: Record<string, string | number | undefined>;
  // ستون تصویر (کاور یا پروفایل)
  img?: string;
  round?: boolean;
  // نمایش سفارشی ستون تصویر (مثلاً موزاییک لیست پخش یا حرف اول نام کاربر)
  thumb?: (r: Row) => ReactNode;
  thumbClass?: string;
  hide?: string[];
  render?: Record<string, (r: Row) => ReactNode>;
  actions?: (r: Row) => ReactNode;
  toolbar?: ReactNode;
  // با تغییر این مقدار، صفحه فعلی دوباره بارگذاری می‌شود
  reload?: number;
  searchHint?: string;
  empty?: string;
  onTotal?: (n: number) => void;
};

const SIZES = [10, 25, 50, 100, 200];
const KEY = "p3-adm-size";
const fa = (n: number) => Number(n || 0).toLocaleString("fa-IR");
const faY = (n: number) => (Number(n) ? Number(n).toLocaleString("fa-IR", { useGrouping: false }) : "—");
const dt = (s: string) => (s ? new Date(s).toLocaleDateString("fa-IR", { year: "numeric", month: "2-digit", day: "2-digit" }) : "—");

const EXTRA_FA: Record<string, string> = { pending: "در انتظار بررسی", approved: "تأییدشده", rejected: "ردشده" };
export const GRP_FA: Record<string, string> = { topic: "موضوع", occasion: "مناسبت", person: "شخصیت", mood: "حال‌وهوا", style: "سبک", place: "مکان" };

// نمایش پیش‌فرض هر ستون (برای جدول و PDF)
export function cellText(key: string, v: any): string {
  if (v === null || v === undefined || v === "") return "—";
  if (key === "kind") return v === "audio" ? "صوت" : v === "video" ? "ویدئو" : String(v);
  if (key === "status") return STATUS_FA[v] ?? EXTRA_FA[v] ?? String(v);
  if (key === "grp") return GRP_FA[v] ?? String(v);
  if (key === "role") return v === "admin" ? "مدیر" : "کاربر";
  if (key === "published") return v ? "منتشرشده" : "پیش‌نویس";
  if (typeof v === "boolean") return v ? "بله" : "خیر";
  if (key === "event_date") return new Date(String(v).slice(0, 10) + "T12:00:00Z").toLocaleDateString("fa-IR", { year: "numeric", month: "2-digit", day: "2-digit" });
  if (key === "duration_sec") return Number(v) ? fmtDur(Number(v)) : "—";
  if (key === "created_at" || key === "published_at") return dt(v);
  if (/year|born|died|hijri/.test(key) && typeof v === "number") return faY(v);
  if (typeof v === "number") return fa(v);
  return String(v);
}

function qs(o: Record<string, any>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  return p.toString();
}

export default function DataTable({ t, params = {}, img, round, thumb, thumbClass, hide = [], render = {}, actions, toolbar, reload = 0, searchHint, empty = "موردی پیدا نشد.", onTotal }: Props) {
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState(true);
  const [exp, setExp] = useState<"" | "xlsx" | "pdf">("");
  const [err, setErr] = useState("");
  const seq = useRef(0);
  const pkey = JSON.stringify(params);

  useEffect(() => { try { const n = Number(localStorage.getItem(KEY)); if (SIZES.includes(n)) setSize(n); } catch {} }, []);
  useEffect(() => { const h = setTimeout(() => setDq(q.trim()), 300); return () => clearTimeout(h); }, [q]);
  // تغییر فیلتر یا جست‌وجو یعنی بازگشت به صفحه اول
  useEffect(() => { setPage(1); }, [dq, pkey]);

  const query = useCallback((extra: Record<string, any> = {}) => qs({ t, ...JSON.parse(pkey), q: dq, sort: sort?.key, dir: sort?.dir, page, size, ...extra }), [t, pkey, dq, sort, page, size]);

  useEffect(() => {
    const my = ++seq.current;
    setBusy(true);
    aGet<Res>(`/table?${query()}`).then((d) => {
      if (my !== seq.current) return;
      setBusy(false);
      if (!d) { setErr("بارگذاری فهرست ناموفق بود."); return; }
      setErr(""); setRes(d); onTotal?.(d.total);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, reload]);

  const hasImg = !!(img || thumb);
  // ستون تصویر (کاور/پروفایل) جدا نمایش داده می‌شود؛ عنوانش در سرستون تصویر می‌آید
  const imgKey = img ?? (thumb ? "cover_url" : "");
  const imgCol = (res?.cols ?? []).find((c) => c.key === imgKey);
  const cols = (res?.cols ?? []).filter((c) => c.key !== imgKey && !hide.includes(c.key));
  const pages = res ? Math.max(1, Math.ceil(res.total / res.size)) : 1;
  const cur = res ? { key: res.sort, dir: res.dir } : null;

  const toggle = (k: string) => {
    const now = cur?.key === k ? cur.dir : null;
    const num = res?.cols.find((c) => c.key === k)?.num || k === "created_at";
    // ستون‌های عددی اول نزولی، متنی اول صعودی
    const first = num ? "desc" : "asc";
    setSort({ key: k, dir: now ? (now === "asc" ? "desc" : "asc") : first });
    setPage(1);
  };
  const changeSize = (n: number) => { setSize(n); setPage(1); try { localStorage.setItem(KEY, String(n)); } catch {} };

  async function xlsx() {
    setExp("xlsx"); setErr("");
    try {
      const r = await fetch(`/api/admin/table?${query({ format: "xlsx", page: undefined, size: undefined })}`, { headers: { "X-Requested-With": "plan3" }, credentials: "same-origin" });
      if (!r.ok) throw new Error();
      const b = await r.blob();
      const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? `${t}.xlsx`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch { setErr("ساخت فایل اکسل ناموفق بود."); }
    setExp("");
  }

  // PDF: نسخه چاپی راست‌به‌چپ با قلم سایت؛ در پنجره چاپ «ذخیره به‌صورت PDF» را انتخاب کنید
  async function pdf() {
    setExp("pdf"); setErr("");
    const d = await aGet<Res>(`/table?${query({ page: 1, size: "all" })}`);
    setExp("");
    if (!d) { setErr("دریافت داده برای PDF ناموفق بود."); return; }
    const ec = d.cols.filter((c) => c.export && !hide.includes(c.key));
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((n) => n.outerHTML).join("");
    const pp = JSON.parse(pkey) as Record<string, any>;
    const filt = [dq && `جست‌وجو: «${dq}»`, pp.status && `وضعیت: ${cellText("status", pp.status)}`, t === "media" && pp.kind && `نوع: ${cellText("kind", pp.kind)}`, pp.year && `سال: ${faY(pp.year)}`].filter(Boolean).join(" · ");
    const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(d.title)}</title>${styles}
<style>@page{size:A4 landscape;margin:12mm}html,body{background:#fff!important;color:#111!important}body{font-family:"Vazirmatn Variable",Vazirmatn,Tahoma,sans-serif;padding:0;margin:0}
.pt{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #8a6a2e;padding-bottom:8px;margin-bottom:10px}.pt h1{font-size:18px;margin:0;color:#111}.pt small{color:#555;font-size:11px}
table{width:100%;border-collapse:collapse;font-size:10.5px}th{background:#8a6a2e!important;color:#fff!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;padding:6px;text-align:start;font-weight:700}
td{padding:5px 6px;border-bottom:1px solid #ddd;color:#111}tr:nth-child(even) td{background:#f6f2ea!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}td.n{text-align:center;font-variant-numeric:tabular-nums}</style></head><body>
<div class="pt"><div><h1>${esc(d.title)}</h1>${filt ? `<small>${esc(filt)}</small>` : ""}</div><small>${fa(d.total)} ردیف · ${new Date().toLocaleDateString("fa-IR", { dateStyle: "long" } as any)}</small></div>
<table><thead><tr><th>#</th>${ec.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>
${d.rows.map((r, i) => `<tr><td class="n">${fa(i + 1)}</td>${ec.map((c) => `<td${c.num ? ' class="n"' : ""}>${esc(cellText(c.key, r[c.key]))}</td>`).join("")}</tr>`).join("")}
</tbody></table></body></html>`;
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;inset:auto 0 0 auto;width:0;height:0;border:0;opacity:0";
    document.body.appendChild(f);
    const doc = f.contentDocument!;
    doc.open(); doc.write(html); doc.close();
    const go = async () => {
      try { await (doc as any).fonts?.ready; } catch {}
      f.contentWindow?.focus(); f.contentWindow?.print();
      setTimeout(() => f.remove(), 60_000);
    };
    if (doc.readyState === "complete") setTimeout(go, 300); else f.onload = () => setTimeout(go, 300);
  }

  const from = res && res.total ? (res.page - 1) * res.size + 1 : 0;
  const to = res ? Math.min(res.total, res.page * res.size) : 0;
  const nums = (() => {
    const out: (number | "…")[] = [];
    const p = res?.page ?? 1;
    for (let i = 1; i <= pages; i++) {
      if (i === 1 || i === pages || Math.abs(i - p) <= 1) out.push(i);
      else if (out[out.length - 1] !== "…") out.push("…");
    }
    return out;
  })();

  return (
    <div className="dt">
      <div className="dt-bar">
        <label className="dt-q">
          <Icon name="search" size={16} />
          <input placeholder={searchHint ?? "جست‌وجو…"} value={q} onChange={(e) => setQ(e.target.value)} aria-label="جست‌وجو" />
          {q && <button type="button" className="dt-x" aria-label="پاک کردن" onClick={() => setQ("")}><Icon name="close" size={14} /></button>}
        </label>
        {toolbar}
        <span className="dt-sp" />
        <div className="dt-exp">
          <button type="button" className="btn sm" onClick={xlsx} disabled={!!exp || !res?.total} title="خروجی اکسل از همه ردیف‌های این فیلتر">
            {exp === "xlsx" ? <span className="spin" /> : <Icon name="file" size={15} />}اکسل
          </button>
          <button type="button" className="btn sm" onClick={pdf} disabled={!!exp || !res?.total} title="نسخه چاپی؛ در پنجره چاپ «ذخیره به‌صورت PDF» را انتخاب کنید">
            {exp === "pdf" ? <span className="spin" /> : <Icon name="pdf" size={15} />}PDF
          </button>
        </div>
      </div>
      {err && <div className="notice bad" role="status">{err}</div>}
      <div className="tbl-wrap dt-wrap" aria-busy={busy}>
        {busy && <div className="dt-load" aria-hidden><i /></div>}
        <table className="tbl dt-tbl">
          <thead><tr>
            {hasImg && <th className={`dt-img ${thumbClass ?? ""}`}>{imgCol?.label ?? ""}</th>}
            {cols.map((c) => {
              const on = cur?.key === c.key;
              return (
                <th key={c.key} className={c.num ? "n" : undefined} aria-sort={on ? (cur!.dir === "asc" ? "ascending" : "descending") : "none"}>
                  <button type="button" className={`dt-sort ${on ? "on" : ""}`} onClick={() => toggle(c.key)}>
                    {c.label}
                    <svg viewBox="0 0 10 14" aria-hidden><path d="M5 1 8.5 5h-7z" className={on && cur!.dir === "asc" ? "a" : ""} /><path d="M5 13 1.5 9h7z" className={on && cur!.dir === "desc" ? "a" : ""} /></svg>
                  </button>
                </th>
              );
            })}
            {actions && <th className="dt-act" />}
          </tr></thead>
          <tbody>
            {!res && busy && Array.from({ length: 6 }, (_, i) => (
              <tr key={i} className="dt-sk">{hasImg && <td><i className="sk-b" /></td>}<td colSpan={8}><i className="sk-l" /></td></tr>
            ))}
            {res?.rows.map((r) => (
              <tr key={r.id}>
                {thumb ? <td className={`dt-img ${thumbClass ?? ""}`}>{thumb(r)}</td> : img && <td className="dt-img">{r[img] ? <img className={`dt-th ${round ? "r" : ""}`} src={r[img]} alt="" loading="lazy" /> : <span className={`dt-th ph ${round ? "r" : ""}`}><Icon name={round ? "user" : "image"} size={16} /></span>}</td>}
                {cols.map((c) => (
                  <td key={c.key} className={c.num ? "n" : undefined}>
                    {render[c.key] ? render[c.key](r) : c.key === "status" ? <Badge status={r.status}>{cellText("status", r.status)}</Badge> : cellText(c.key, r[c.key])}
                  </td>
                ))}
                {actions && <td className="acts-cell dt-act">{actions(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {res && !res.rows.length && !busy && <p className="muted dt-empty">{empty}</p>}
      </div>
      <div className="dt-foot">
        <span className="muted">{res ? (res.total ? `${fa(from)}–${fa(to)} از ${fa(res.total)}` : "۰ ردیف") : "…"}</span>
        <nav className="dt-pg" aria-label="صفحه‌بندی">
          <button type="button" disabled={busy || (res?.page ?? 1) <= 1} onClick={() => setPage((res?.page ?? 2) - 1)} aria-label="صفحه قبل"><svg viewBox="0 0 24 24" aria-hidden><path d="m9 6 6 6-6 6" /></svg></button>
          {nums.map((n, i) => n === "…" ? <span key={`g${i}`} className="dt-gap">…</span> : (
            <button type="button" key={n} className={n === res?.page ? "on" : ""} aria-current={n === res?.page ? "page" : undefined} disabled={busy && n !== res?.page} onClick={() => setPage(n)}>{fa(n)}</button>
          ))}
          <button type="button" disabled={busy || (res?.page ?? 1) >= pages} onClick={() => setPage((res?.page ?? 0) + 1)} aria-label="صفحه بعد"><svg viewBox="0 0 24 24" aria-hidden><path d="m15 6-6 6 6 6" /></svg></button>
        </nav>
        <label className="dt-size">در هر صفحه
          <select value={size} onChange={(e) => changeSize(Number(e.target.value))}>{SIZES.map((n) => <option key={n} value={n}>{fa(n)}</option>)}</select>
        </label>
      </div>
    </div>
  );
}
