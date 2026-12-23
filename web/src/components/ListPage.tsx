import { apiGet } from "@/lib/server";
import PageGrid, { PageItem } from "@/components/PageGrid";
import SmartHome, { SmartData } from "@/components/SmartHome";

// برگه فهرست: داده و چینش از /api/pages/{page} می‌آید (چینش در پنل مدیریت ← برگه‌ها).
const PER_PAGE = 48;

export type ListQuery = Promise<{ q?: string; p?: string }>;

export default async function ListPage({ page, title, query }: { page: string; title: string; query: ListQuery }) {
  const sp = await query;
  const q = (typeof sp.q === "string" ? sp.q : "").slice(0, 60).trim();
  const num = Math.min(10000, Math.max(1, Math.floor(Number(sp.p)) || 1));
  const d = await apiGet<{ items: PageItem[]; total: number }>(`/pages/${page}?limit=${PER_PAGE}&offset=${(num - 1) * PER_PAGE}&q=${encodeURIComponent(q)}`, 0);
  const smart = page === "events" ? await apiGet<SmartData>("/smart?occasions_only=1", 120) : null;
  return (
    <>
      {page === "events" && <SmartHome initial={smart} occasionsOnly grid />}
      <div className="sec"><h2>{title}</h2></div>
      {!d?.items?.length && !q ? <p className="muted">هنوز موردی ثبت نشده است.</p> : <PageGrid items={d?.items ?? []} title={title} pager={{ page: num, pages: Math.max(1, Math.ceil((d?.total ?? 0) / PER_PAGE)), q, total: d?.total }} />}
    </>
  );
}
