"use client";

// صفحه‌بندی شماره‌دار مشترک همه فهرست‌ها (صوت، ویدئو، مداحان، سخنرانان، شاعران، هیئت‌ها و صفحه‌های آثار)
// با href پیوند واقعی می‌سازد (مناسب موتورهای جست‌وجو)؛ با onPage بدون بارگذاری دوباره صفحه عوض می‌شود.
import Link from "@/components/Link";
import { useEffect, useState } from "react";

const fa = (n: number) => n.toLocaleString("fa-IR");

// شماره‌های قابل نمایش: اول، آخر و چند صفحه اطراف صفحه فعلی؛ «…» برای فاصله‌ها
export function pageList(page: number, pages: number, around = 1): (number | "gap")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | "gap")[] = [1];
  let s = Math.max(2, page - around), e = Math.min(pages - 1, page + around);
  if (page <= 3) { s = 2; e = Math.max(e, 4); }
  if (page >= pages - 2) { s = Math.min(s, pages - 3); e = pages - 1; }
  if (s > 2) out.push("gap");
  for (let i = s; i <= e; i++) out.push(i);
  if (e < pages - 1) out.push("gap");
  out.push(pages);
  return out;
}

type Props = {
  page: number;
  pages: number;
  total?: number;
  href?: (p: number) => string;
  onPage?: (p: number) => void;
  busy?: boolean;
  label?: string;
};

const Chev = ({ dir }: { dir: "prev" | "next" }) => (
  // در راست‌به‌چپ «قبلی» به راست و «بعدی» به چپ اشاره می‌کند
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d={dir === "prev" ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export default function Pagination({ page, pages, total, href, onPage, busy, label = "صفحه‌بندی" }: Props) {
  const [jump, setJump] = useState("");
  useEffect(() => setJump(""), [page]);
  if (pages <= 1) return null;

  const Item = ({ p, cls, children, aria, rel }: { p: number; cls: string; children: React.ReactNode; aria?: string; rel?: string }) => {
    const off = p < 1 || p > pages;
    const cur = p === page && cls.includes("pgn-num");
    if (off) return <span className={`${cls} off`} aria-disabled="true" aria-label={aria}>{children}</span>;
    if (cur) return <span className={`${cls} on`} aria-current="page" aria-label={`صفحه ${fa(p)}، صفحه فعلی`}>{children}</span>;
    if (href) return <Link href={href(p)} className={cls} aria-label={aria ?? `صفحه ${fa(p)}`} rel={rel} scroll={!onPage}>{children}</Link>;
    return <button type="button" className={cls} aria-label={aria ?? `صفحه ${fa(p)}`} disabled={busy} onClick={() => onPage?.(p)}>{children}</button>;
  };

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Math.floor(Number(jump.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))));
    if (!n || n < 1) return;
    const p = Math.min(pages, n);
    if (p === page) return;
    if (onPage) onPage(p); else if (href) window.location.assign(href(p));
  };

  return (
    <nav className={`pgn ${busy ? "busy" : ""}`} aria-label={label}>
      <div className="pgn-row">
        <Item p={page - 1} cls="pgn-step" aria="صفحه قبل" rel="prev"><Chev dir="prev" /><span>صفحه قبل</span></Item>
        <ol className="pgn-nums">
          {pageList(page, pages).map((p, i) => p === "gap"
            ? <li key={`g${i}`} className="pgn-gap" aria-hidden>…</li>
            : <li key={p}><Item p={p} cls="pgn-num">{fa(p)}</Item></li>)}
        </ol>
        <span className="pgn-mini" aria-hidden><b>{fa(page)}</b> / {fa(pages)}</span>
        <Item p={page + 1} cls="pgn-step" aria="صفحه بعد" rel="next"><span>صفحه بعد</span><Chev dir="next" /></Item>
      </div>
      <div className="pgn-meta">
        <span className="pgn-info muted" role="status">
          <span>صفحه <b>{fa(page)}</b> از {fa(pages)}</span>
          {typeof total === "number" && total >= 0 && <><i aria-hidden /><span>{fa(total)} مورد</span></>}
        </span>
        {pages > 7 && (
          <form className="pgn-jump" onSubmit={go}>
            <label>
              <span>رفتن به صفحه</span>
              <input inputMode="numeric" value={jump} onChange={(e) => setJump(e.target.value)} placeholder={fa(page)} aria-label="شماره صفحه" maxLength={5} />
            </label>
            <button type="submit" className="pgn-go" disabled={busy || !jump.trim()}>برو</button>
          </form>
        )}
      </div>
    </nav>
  );
}
