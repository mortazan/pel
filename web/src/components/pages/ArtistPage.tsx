import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { apiGet } from "@/lib/server";
import { artistPath, decodeSlug } from "@/lib/paths";
import { normCard } from "@/lib/types";
import YearArchive from "@/components/YearArchive";
import PlayAll from "@/components/PlayAll";
import FollowButton from "@/components/FollowButton";
import Avatar from "@/components/Avatar";
import ImageZoom from "@/components/ImageZoom";
import { pageOf, withPage, type Paged } from "@/lib/page";

export const revalidate = 120;
export type ArtistProps = { params: Promise<{ slug: string }>; searchParams: Promise<{ kind?: string; sort?: string; p?: string }> };
type Artist = { role: string; id: number; slug: string; name: string; bio: string; avatar_url: string; followers: number; media_count: number; total_views: number };

const getArtist = (slug: string) => apiGet<Artist>(`/artists/${encodeURIComponent(slug)}`, 120);

export async function artistMetadata({ params }: ArtistProps): Promise<Metadata> {
  const a = await getArtist(decodeSlug((await params).slug));
  return a ? { title: a.name, description: a.bio?.slice(0, 160) || `آثار ${a.name}`, alternates: { canonical: artistPath(a.slug, a.role) } } : { title: "یافت نشد" };
}

// role نقشی که این مسیر نمایش می‌دهد؛ مسیر قدیمی /artists بدون نقش است و به آدرس درست می‌رود
export default async function ArtistPage({ params, searchParams, role }: ArtistProps & { role?: "madah" | "sokhanran" }) {
  const slug = decodeSlug((await params).slug);
  const sp = await searchParams;
  const kind = sp.kind === "audio" || sp.kind === "video" ? sp.kind : "";
  const sort = sp.sort === "popular" ? "popular" : "new";
  const page = pageOf(sp.p);
  const a = await apiGet<Artist>(`/artists/${encodeURIComponent(slug)}`, 120);
  if (!a) notFound();
  const base = artistPath(a.slug, a.role);
  if ((a.role === "sokhanran" ? "sokhanran" : "madah") !== role) {
    const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]).toString();
    redirect(qs ? `${base}?${qs}` : base);
  }
  const prof = await apiGet<{ enabled: boolean }>(`/profiles/artist/${encodeURIComponent(a.slug)}/has`, 120);
  const q = encodeURIComponent(slug);
  const endpoint = `/media?artist=${q}${kind ? `&kind=${kind}` : ""}${sort === "popular" ? "&sort=popular" : ""}`;
  const r = await apiGet<Paged>(withPage(endpoint, page), 60);
  const items = r?.items ?? [], next = r?.next_cursor ?? null;
  const cards = items.map(normCard);
  const url = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(kind ? { kind } : {}), ...(sort === "popular" ? { sort } : {}), ...o });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    const s = p.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };
  return (
    <>
      <header className="ch-h">
        <ImageZoom src={a.avatar_url || undefined} alt={a.name} round><Avatar name={a.name} src={a.avatar_url || undefined} id={a.id} size={96} /></ImageZoom>
        <div className="ch-i">
          <h1>{a.name}</h1>
          <p className="muted">{Number(a.followers).toLocaleString("fa-IR")} دنبال‌کننده · {Number(a.media_count).toLocaleString("fa-IR")} اثر · {Number(a.total_views).toLocaleString("fa-IR")} بازدید</p>
          {a.bio && <p className="ch-bio">{a.bio}</p>}
          <div className="hero-act"><FollowButton type="artist" id={Number(a.id)} next={base} /><PlayAll items={cards} label="پخش صوت‌ها" />{prof?.enabled && <Link className="btn prof-link" href={`${base}/biography`}><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" d="M5 4h10l4 4v12H5zM14 4v5h5M8.5 13h7M8.5 16.5h5" /></svg>صفحه اختصاصی</Link>}</div>
        </div>
      </header>
      <div className="ch-bar">
        <nav className="chips" aria-label="نوع">
          {([["", "همه"], ["audio", "صوت"], ["video", "ویدئو"]] as const).map(([k, l]) => <Link key={k} href={url({ kind: k })} className={`chip ${kind === k ? "on" : ""}`}>{l}</Link>)}
        </nav>
        <nav className="chips" aria-label="مرتب‌سازی">
          <Link href={url({ sort: "" })} className={`chip ${sort === "new" ? "on" : ""}`}>تازه‌ترین</Link>
          <Link href={url({ sort: "popular" })} className={`chip ${sort === "popular" ? "on" : ""}`}>پربازدیدترین</Link>
        </nav>
      </div>
      <YearArchive key={endpoint} items={items} next={next} endpoint={endpoint} page={page} total={r?.total} />
      {!cards.length && page === 1 && <p className="muted">اثری با این فیلتر نیست.</p>}
    </>
  );
}
