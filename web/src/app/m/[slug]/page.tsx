import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { apiGet, PUBLIC_API } from "@/lib/server";
import { Detail, normCard, RelCard } from "@/lib/types";
import { fmtDur, fmtViews } from "@/lib/format";
import Lyrics from "@/components/Lyrics";
import { Actions } from "@/components/PlayButton";
import MediaStage from "@/components/MediaStage";
import Row from "@/components/Row";
import { categoryPath } from "@/lib/paths";
import { safeJson } from "@/lib/seo";
import Rating from "@/components/Rating";
import Comments from "@/components/Comments";
import RelatedPlaylist from "@/components/RelatedPlaylist";
import ChannelRow from "@/components/ChannelRow";
import Description from "@/components/Description";

export const revalidate = 10;

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const d = await apiGet<any>(`/media/${slug}`, 10);
  if (!d) return { title: "یافت نشد" };
  const desc = d.description || `${d.title}${d.artist?.name ? " با نوای " + d.artist.name : ""}`;
  return {
    title: d.title, description: desc.slice(0, 160),
    alternates: { canonical: `/m/${slug}` },
    openGraph: { title: d.title, description: desc.slice(0, 160), type: d.kind === "video" ? "video.other" : "music.song", images: d.cover_url ? [d.cover_url] : [] },
  };
}

export default async function MediaPage({ params }: Props) {
  const { slug } = await params;
  const raw = await apiGet<any>(`/media/${slug}`, 10);
  if (!raw) notFound();
  const d: Detail = { ...normCard(raw), description: raw.description, stream_url: raw.stream_url, categories: raw.categories ?? [], poet: raw.poet ?? null, hayat: raw.hayat ?? null, thumbs: raw.thumbs ?? null, sources: raw.sources ?? [], reels: raw.reels ?? [], artists: raw.artists ?? [], poets: raw.poets ?? [], hayats: raw.hayats ?? [] };
  const people: [string, string, NonNullable<Detail["artists"]>][] = [
    ["مداح", "/madahan", d.artists!.filter((x) => x.role === "madah")],
    ["سخنران", "/sokhanranan", d.artists!.filter((x) => x.role === "sokhanran")],
    ["شاعر", "/poets", d.poets!],
    ["هیئت", "/heyat-ha", d.hayats!],
  ];
  const KINDS: [string, string][] = [["occasion", "مناسبت"], ["style", "سبک"], ["speech_topic", "موضوع"]];
  const [related, credits, jsonld, tags, chan] = await Promise.all([
    apiGet<any[]>(`/media/${slug}/related?limit=30`, 10),
    apiGet<{ role: string; name: string }[]>(`/media/${slug}/credits`, 300),
    apiGet<any>(`/media/${slug}/jsonld`, 300),
    apiGet<{ slug: string; name: string }[]>(`/media/${slug}/tags`, 300),
    raw.artist?.slug ? apiGet<{ id: number; avatar_url: string; followers: number }>(`/artists/${encodeURIComponent(raw.artist.slug)}`, 120) : Promise.resolve(null),
  ]);
  const rel: RelCard[] = (related ?? []).map((x) => ({ ...normCard(x), why: x.why, n: x.n }));
  const nextVideo = d.kind === "video" ? rel.find((r) => r.kind === "video") : undefined;
  const nextAudio = d.kind === "audio" ? rel.filter((r) => r.kind === "audio") : [];

  return (
    <>
      {jsonld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(jsonld) }} />}
      <div className="watch">
        <div>
          <MediaStage key={d.id} card={d} streamUrl={d.stream_url} sources={d.sources ?? []} reels={d.reels ?? []} thumbs={d.thumbs ?? undefined}
            nextHref={nextVideo ? `/m/${nextVideo.slug}` : undefined} nextTitle={nextVideo?.title} audioList={nextAudio} />
          <h1 style={{ fontSize: 22, margin: "16px 0 4px" }}>{d.title}</h1>
          {d.artist?.slug && chan ? (
            <ChannelRow id={Number(chan.id)} slug={d.artist.slug} name={d.artist.name} avatar={chan.avatar_url || undefined} followers={Number(chan.followers)} />
          ) : (
            <p className="muted">{d.artist?.name}</p>
          )}
          <Actions id={d.id} slug={d.slug} kind={d.kind} card={d} />
          <Rating slug={d.slug} />
          {people.map(([label, base, list]) => list.length > 0 && (
            <div className="chips" key={label}>
              <span className="muted">{label}:</span>
              {list.map((x) => <Link key={x.slug} className="chip" href={`${base}/${encodeURIComponent(x.slug)}`}>{x.avatar_url && <img src={x.avatar_url} alt="" />}{x.name}</Link>)}
            </div>
          ))}
          {!!tags?.length && (
            <div className="chips tagrow" aria-label="برچسب‌ها">{tags.map((t) => <Link key={t.slug} className="chip tag" href={`/tags/${encodeURIComponent(t.slug)}`}>{t.name}</Link>)}</div>
          )}
          {[...KINDS, ["", ""] as [string, string]].map(([kind, label]) => {
            const list = d.categories.filter((c) => (kind ? c.kind === kind : !KINDS.some(([k]) => k === c.kind)));
            return list.length > 0 && (
              <div className="chips" key={kind || "other"}>
                {label && <span className="muted">{label}:</span>}
                {list.map((c) => <Link key={c.slug} className="chip" href={kind === "speech_topic" ? `/speeches?topic=${encodeURIComponent(c.slug)}` : categoryPath(c.slug, c.kind)}>{c.name}</Link>)}
              </div>
            );
          })}
          <Description meta={<>{fmtViews(d.views)} بازدید{d.duration_sec ? ` · ${fmtDur(d.duration_sec)}` : ""}</>} text={d.description || undefined} />
          <Lyrics slug={d.slug} mediaId={d.id} />
          <Comments slug={d.slug} mediaId={d.id} />
          {credits && credits.length > 0 && (
            <section>
              <div className="sec"><h2>شناسنامه تولید</h2></div>
              <div className="arow">{credits.map((c, i) => <div className="ar" key={i}><div><small className="muted">{c.role}</small><br /><b>{c.name}</b></div></div>)}</div>
            </section>
          )}
        </div>
        <aside className="watch-side">
          <RelatedPlaylist items={rel} currentId={d.id} currentKind={d.kind} />
        </aside>
      </div>
    </>
  );
}
