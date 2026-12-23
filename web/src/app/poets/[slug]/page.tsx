import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import { safeJson } from "@/lib/seo";
import YearArchive from "@/components/YearArchive";
import FollowButton from "@/components/FollowButton";
import ImageZoom from "@/components/ImageZoom";
import { decodeSlug } from "@/lib/paths";
import { pageOf, type Paged } from "@/lib/page";

export const revalidate = 120;
type Props = { params: Promise<{ slug: string }> };
type Data = { poet: any; items: any[]; next_cursor: number | null; total: number; artists: { slug: string; name: string; n: number }[] };

const years = (p: any) => (p.born_year || p.died_year ? `${p.born_year ? Number(p.born_year).toLocaleString("fa-IR", { useGrouping: false }) : "؟"} تا ${p.died_year ? Number(p.died_year).toLocaleString("fa-IR", { useGrouping: false }) : "؟"}` : "");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await apiGet<Data>(`/poets/${(await params).slug}`, 120);
  if (!d) return { title: "یافت نشد" };
  const desc = d.poet.bio ? String(d.poet.bio).slice(0, 160) : `آثار منتشرشده با اشعار ${d.poet.name}`;
  return { title: d.poet.name, description: desc, alternates: { canonical: `/poets/${d.poet.slug}` }, openGraph: { title: d.poet.name, description: desc, images: d.poet.avatar_url ? [d.poet.avatar_url] : [] } };
}

export default async function PoetPage({ params, searchParams }: Props & { searchParams?: Promise<{ p?: string }> }) {
  const { slug } = await params;
  const page = pageOf((await searchParams)?.p);
  const [d, pd] = await Promise.all([
    apiGet<Data>(`/poets/${slug}`, 120),
    page > 1 ? apiGet<Paged>(`/media?poet=${encodeURIComponent(decodeSlug(slug))}&page=${page}`, 60) : Promise.resolve(null),
  ]);
  if (!d) notFound();
  const list = pd?.items ?? d.items;
  const p = d.poet;
  const prof = await apiGet<{ enabled: boolean }>(`/profiles/poet/${encodeURIComponent(p.slug)}/has`, 120);
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const ld = { "@context": "https://schema.org", "@type": "Person", name: p.name, description: p.bio || undefined, image: p.avatar_url || undefined, url: `${site}/poets/${p.slug}` };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(ld) }} />
      <section className="hero prof">
        <ImageZoom src={p.avatar_url || undefined} alt={p.name} round><div className="prof-av" style={p.avatar_url ? { backgroundImage: `url(${p.avatar_url})` } : undefined} aria-hidden /></ImageZoom>
        <div>
          <h1>{p.name}</h1>
          <p className="muted">{[p.era, years(p)].filter(Boolean).join(" · ")}{(p.era || years(p)) ? " · " : ""}{Number(d.total).toLocaleString("fa-IR")} اثر با اشعار این شاعر</p>
          {p.bio && <p className="bio">{p.bio}</p>}
          <div className="row-btns">
            <FollowButton type="poet" id={Number(p.id)} next={`/poets/${p.slug}`} />
            {prof?.enabled && <Link className="btn prof-link" href={`/poets/${encodeURIComponent(p.slug)}/biography`}><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" d="M5 4h10l4 4v12H5zM14 4v5h5M8.5 13h7M8.5 16.5h5" /></svg>صفحه اختصاصی</Link>}
            <Link className="btn" href={`/search?poet=${encodeURIComponent(p.slug)}`}>جست‌وجو و فیلتر در آثار</Link>
          </div>
        </div>
      </section>
      {d.artists?.length > 0 && (
        <section>
          <div className="sec"><h2>مداحان این اشعار</h2></div>
          <div className="chips">{d.artists.map((a) => <Link key={a.slug} className="chip" href={`/search?poet=${encodeURIComponent(p.slug)}&artist=${encodeURIComponent(a.slug)}`}>{a.name} ({Number(a.n).toLocaleString("fa-IR")})</Link>)}</div>
        </section>
      )}
      <YearArchive key={p.slug} title="آثار" items={list} next={d.next_cursor} endpoint={`/poets/${encodeURIComponent(p.slug)}`} yearBase={`/media?poet=${encodeURIComponent(p.slug)}`} playAll page={pd ? page : 1} total={pd?.total ?? Number(d.total)} />
      {d.items.length === 0 && <p className="muted">هنوز اثر منتشرشده‌ای با اشعار این شاعر نیست.</p>}
    </>
  );
}
