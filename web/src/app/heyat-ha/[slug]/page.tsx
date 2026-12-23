import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import { decodeSlug } from "@/lib/paths";
import { safeJson, safeUrl } from "@/lib/seo";
import YearArchive from "@/components/YearArchive";
import FollowButton from "@/components/FollowButton";
import ImageZoom from "@/components/ImageZoom";
import { pageOf, type Paged } from "@/lib/page";

export const revalidate = 120;
type Props = { params: Promise<{ slug: string }> };
type Data = { hayat: any; items: any[]; next_cursor: number | null; total: number; artists: { slug: string; name: string; n: number }[] };

const LINKS: [string, string][] = [["telegram", "تلگرام"], ["instagram", "اینستاگرام"], ["eitaa", "ایتا"], ["bale", "بله"], ["rubika", "روبیکا"], ["aparat", "آپارات"], ["youtube", "یوتیوب"], ["website", "وب‌سایت"]];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await apiGet<Data>(`/hayats/${encodeURIComponent(decodeSlug((await params).slug))}`, 120);
  if (!d) return { title: "یافت نشد" };
  const h = d.hayat;
  const desc = h.description ? String(h.description).slice(0, 160) : `آثار ضبط‌شده در ${h.name}${h.city ? " " + h.city : ""}`;
  return { title: h.name, description: desc, alternates: { canonical: `/heyat-ha/${h.slug}` }, openGraph: { title: h.name, description: desc, images: h.cover_url || h.avatar_url ? [h.cover_url || h.avatar_url] : [] } };
}

export default async function HayatPage({ params, searchParams }: Props & { searchParams?: Promise<{ p?: string }> }) {
  const slug = decodeSlug((await params).slug);
  const page = pageOf((await searchParams)?.p);
  const [d, pd] = await Promise.all([
    apiGet<Data>(`/hayats/${encodeURIComponent(slug)}`, 120),
    page > 1 ? apiGet<Paged>(`/media?hayat=${encodeURIComponent(slug)}&page=${page}`, 60) : Promise.resolve(null),
  ]);
  if (!d) notFound();
  const list = pd?.items ?? d.items;
  const h = d.hayat;
  const prof = await apiGet<{ enabled: boolean }>(`/profiles/hayat/${encodeURIComponent(h.slug)}/has`, 120);
  const links = (h.links ?? {}) as Record<string, string>;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const ld = {
    "@context": "https://schema.org", "@type": "Organization", name: h.name, description: h.description || undefined, image: h.avatar_url || undefined,
    url: `${site}/heyat-ha/${h.slug}`, address: h.city ? { "@type": "PostalAddress", addressLocality: h.city, streetAddress: h.address || undefined } : undefined,
    sameAs: LINKS.map(([k]) => safeUrl(links[k])).filter(Boolean),
  };
  const phone = links.phone && /^\+?\d{5,16}$/.test(links.phone) ? links.phone : null;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(ld) }} />
      {h.cover_url && <ImageZoom src={h.cover_url} alt={`تصویر ${h.name}`} className="iz-wide"><div className="cover-bn" style={{ backgroundImage: `url(${h.cover_url})` }} role="img" aria-label={`تصویر ${h.name}`} /></ImageZoom>}
      <section className="hero prof">
        <ImageZoom src={h.avatar_url || undefined} alt={h.name} round><div className="prof-av" style={h.avatar_url ? { backgroundImage: `url(${h.avatar_url})` } : undefined} aria-hidden /></ImageZoom>
        <div>
          <h1>{h.name}</h1>
          <p className="muted">{[h.city, `${Number(d.total).toLocaleString("fa-IR")} اثر`].filter(Boolean).join(" · ")}</p>
          {h.description && <p className="bio">{h.description}</p>}
          <div className="row-btns">
            <FollowButton type="hayat" id={Number(h.id)} next={`/heyat-ha/${h.slug}`} />
            {prof?.enabled && <Link className="btn prof-link" href={`/heyat-ha/${encodeURIComponent(h.slug)}/biography`}><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" d="M5 4h10l4 4v12H5zM14 4v5h5M8.5 13h7M8.5 16.5h5" /></svg>صفحه اختصاصی</Link>}
            <Link className="btn" href={`/search?hayat=${encodeURIComponent(h.slug)}`}>جست‌وجو و فیلتر در آثار</Link>
          </div>
        </div>
      </section>

      {(h.schedule || h.address || phone || LINKS.some(([k]) => safeUrl(links[k]))) && (
        <section className="panel">
          <h2>اطلاعات هیئت</h2>
          <dl className="kv">
            {h.schedule && <div><dt>زمان برگزاری</dt><dd>{h.schedule}</dd></div>}
            {h.address && <div><dt>نشانی</dt><dd>{h.address}</dd></div>}
            {phone && <div><dt>تلفن</dt><dd><a href={`tel:${phone}`} dir="ltr">{phone}</a></dd></div>}
          </dl>
          <div className="chips">
            {LINKS.map(([k, l]) => { const u = safeUrl(links[k]); return u ? <a key={k} className="chip" href={u} target="_blank" rel="noopener noreferrer nofollow">{l}</a> : null; })}
          </div>
        </section>
      )}

      {d.artists?.length > 0 && (
        <section>
          <div className="sec"><h2>مداحان این هیئت</h2></div>
          <div className="chips">{d.artists.map((a) => <Link key={a.slug} className="chip" href={`/search?hayat=${encodeURIComponent(h.slug)}&artist=${encodeURIComponent(a.slug)}`}>{a.name} ({Number(a.n).toLocaleString("fa-IR")})</Link>)}</div>
        </section>
      )}
      <YearArchive key={h.slug} title="آثار ضبط‌شده" items={list} next={d.next_cursor} endpoint={`/hayats/${encodeURIComponent(h.slug)}`} yearBase={`/media?hayat=${encodeURIComponent(h.slug)}`} playAll page={pd ? page : 1} total={pd?.total ?? Number(d.total)} />
      {d.items.length === 0 && <p className="muted">هنوز اثری برای این هیئت ثبت نشده است.</p>}
    </>
  );
}
