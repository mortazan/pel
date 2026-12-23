import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import { normCard } from "@/lib/types";
import YearArchive from "@/components/YearArchive";
import PlayAll from "@/components/PlayAll";
import { pageOf, withPage } from "@/lib/page";

export const revalidate = 120;
type Props = { params: Promise<{ slug: string }>; searchParams?: Promise<{ p?: string }> };
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = dec((await params).slug);
  const d = await apiGet<any>(`/tags/${encodeURIComponent(slug)}`, 120);
  return d ? { title: `#${d.tag.name}`, alternates: { canonical: `/tags/${slug}` } } : { title: "یافت نشد" };
}

export default async function TagPage({ params, searchParams }: Props) {
  const slug = dec((await params).slug);
  const page = pageOf((await searchParams)?.p);
  const [d, res, count] = await Promise.all([
    apiGet<any>(`/tags/${encodeURIComponent(slug)}`, 120),
    apiGet<any>(withPage(`/media?tag=${encodeURIComponent(slug)}&sort=popular`, page), 120),
    apiGet<any>(`/search?tag=${encodeURIComponent(slug)}&limit=1`, 120),
  ]);
  if (!d) notFound();
  const items = (res?.items ?? []).map(normCard);
  return (
    <>
      <header className="page-h">
        <h1><span className="hash">#</span>{d.tag.name}</h1>
        <p className="muted">{(count?.total ?? items.length).toLocaleString("fa-IR")} اثر</p>
        <div className="hero-act">
          <PlayAll items={items} label="پخش صوت‌ها" />
          <Link className="btn" href={`/search?tag=${encodeURIComponent(slug)}`}>جست‌وجوی پیشرفته در این برچسب</Link>
        </div>
      </header>
      {!!d.related?.length && (
        <nav className="chips tagrow" aria-label="برچسب‌های مرتبط">
          {d.related.map((t: any) => <Link key={t.slug} className="chip tag" href={`/tags/${encodeURIComponent(t.slug)}`}>{t.name}</Link>)}
        </nav>
      )}
      <YearArchive key={slug} items={res?.items ?? []} next={res?.next_cursor ?? null} endpoint={`/media?tag=${encodeURIComponent(slug)}&sort=popular`} page={page} total={res?.total} />
      {!items.length && page === 1 && <p className="muted">هنوز اثری با این برچسب نیست.</p>}
    </>
  );
}
