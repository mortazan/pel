"use client";

import Link from "@/components/Link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { seenOfHref } from "@/lib/interests";
import Pagination from "@/components/Pagination";

export type PageItem = { ref?: string; title: string; image_url: string; href: string; sub?: string; works?: number; hidden?: boolean; children?: PageItem[] };

const norm = (s: string) => s.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u064B-\u065F\u0640\u200c]/g, "").toLowerCase();

function Card({ x, i }: { x: PageItem; i: number }) {
  return (
    <Link href={x.href} className="pg-it">
      <div className={`cv g${(i % 5) + 1}`} style={x.image_url ? { backgroundImage: `url("${x.image_url.replace(/"/g, "%22")}")` } : undefined} />
      <b>{x.title}</b>
      {(x.sub || x.works) ? <small className="muted">{[x.sub, x.works ? `${x.works.toLocaleString("fa-IR")} اثر` : ""].filter(Boolean).join(" · ")}</small> : null}
    </Link>
  );
}

// موردهای دارای زیرمجموعه (مثل ماه‌های قمری) به‌صورت سرگروه با شبکه جدا نمایش داده می‌شوند.
// وقتی pager داده شود، جست‌وجو و صفحه‌بندی سمت سرور است و فقط موردهای همین صفحه فرستاده می‌شوند.
export type Pager = { page: number; pages: number; q: string; total?: number };

export default function PageGrid({ items, title, pager }: { items: PageItem[]; title: string; pager?: Pager }) {
  const [q, setQ] = useState(pager?.q ?? "");
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (!pager || q.trim() === pager.q) return;
    const t = setTimeout(() => router.replace(q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path, { scroll: false }), 350);
    return () => clearTimeout(t);
  }, [q, pager, path, router]);
  const href = (p: number) => { const s = new URLSearchParams(); if (pager?.q) s.set("q", pager.q); if (p > 1) s.set("p", String(p)); const t = s.toString(); return t ? `${path}?${t}` : path; };
  // موردهایی که بازدیدکننده بیشتر دیده جلوتر می‌آیند؛ بقیه به ترتیب چینش مدیر می‌مانند
  const [rank, setRank] = useState<Record<string, number>>({});
  useEffect(() => { setRank(Object.fromEntries(items.map((x) => [x.href, seenOfHref(x.href)]))); }, [items]);
  const n = pager ? "" : norm(q.trim());
  const hit = (x: PageItem) => !n || norm(x.title).includes(n);
  const flat = items.filter((x) => !x.children?.length && hit(x)).sort((a, b) => (rank[b.href] ?? 0) - (rank[a.href] ?? 0));
  const groups = items.filter((x) => x.children?.length)
    .map((g) => ({ g, list: hit(g) ? g.children! : g.children!.filter(hit) }))
    .filter((x) => x.list.length);
  return (
    <>
      <input className="dir-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`جست‌وجو در ${title}…`} aria-label={`جست‌وجو در ${title}`} />
      {!flat.length && !groups.length && <p className="muted">موردی پیدا نشد.</p>}
      {groups.map(({ g, list }) => (
        <section key={g.ref || g.href + g.title}>
          <h3 className="pg-h"><Link href={g.href}>{g.title}</Link></h3>
          <div className="pg-grid">{list.map((x, i) => <Card key={x.ref || x.href + x.title} x={x} i={i} />)}</div>
        </section>
      ))}
      {flat.length > 0 && <div className="pg-grid">{flat.map((x, i) => <Card key={x.ref || x.href + x.title} x={x} i={i} />)}</div>}
      {pager && pager.pages > 1 && <Pagination page={pager.page} pages={pager.pages} total={pager.total} href={href} label={`صفحه‌بندی ${title}`} />}
    </>
  );
}
