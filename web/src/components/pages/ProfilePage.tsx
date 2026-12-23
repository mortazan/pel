import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { apiGet } from "@/lib/server";
import { artistPath, decodeSlug } from "@/lib/paths";
import { safeJson, safeUrl } from "@/lib/seo";
import { normCard } from "@/lib/types";
import ImageZoom from "@/components/ImageZoom";
import FollowButton from "@/components/FollowButton";
import PlayAll from "@/components/PlayAll";
import MediaCard from "@/components/MediaCard";
import { CardGrid } from "@/components/MediaGrid";

// صفحه اختصاصی (بیوگرافی) مداح، سخنران، شاعر یا هیئت که مدیر سایت از «صفحات اختصاصی» فعال می‌کند.
export type ProfileType = "artist" | "poet" | "hayat";
export type ProfileProps = { params: Promise<{ slug: string }> };
type KV = { k: string; v: string };
type TL = { year: string; text: string };
type PLink = { label: string; url: string };
type Owner = {
  id: number; slug: string; name: string; avatar_url: string; role: string; city: string; era: string; born_year: number; died_year: number; short_bio: string;
  headline: string; intro: string; bio: string; cover_url: string; photo_url: string; quote: string; quote_by: string; accent: string;
  facts: KV[]; timeline: TL[]; gallery: string[]; links: PLink[]; updated_at: string; works: number; views: number; followers: number; first_year: number | null;
};
type Data = { type: ProfileType; owner: Owner; top: any[]; latest: any[] };

const fa = (n: number) => Number(n || 0).toLocaleString("fa-IR");
const faY = (n: number) => Number(n).toLocaleString("fa-IR", { useGrouping: false });
const load = (t: ProfileType, slug: string) => apiGet<Data>(`/profiles/${t}/${encodeURIComponent(slug)}`, 120);

export function ownerPath(t: ProfileType, o: { slug: string; role?: string }) {
  return t === "artist" ? artistPath(o.slug, o.role) : t === "poet" ? `/poets/${encodeURIComponent(o.slug)}` : `/heyat-ha/${encodeURIComponent(o.slug)}`;
}
function kicker(t: ProfileType, role: string) {
  return t === "poet" ? "شاعر آیینی" : t === "hayat" ? "هیئت مذهبی" : role === "sokhanran" ? "سخنران" : "مداح اهل‌بیت";
}
const sectionOf = (t: ProfileType, role: string) => (t === "poet" ? ["/poets", "شاعران"] : t === "hayat" ? ["/heyat-ha", "هیئت‌ها"] : role === "sokhanran" ? ["/sokhanranan", "سخنرانان"] : ["/madahan", "مداحان"]);

export async function profileMetadata(t: ProfileType, { params }: ProfileProps): Promise<Metadata> {
  const d = await load(t, decodeSlug((await params).slug));
  if (!d) return { title: "یافت نشد" };
  const o = d.owner;
  const desc = (o.intro || o.bio || o.short_bio || `زندگی‌نامه ${o.name}`).replace(/\s+/g, " ").slice(0, 160);
  const img = o.cover_url || o.photo_url || o.avatar_url;
  return { title: `زندگی‌نامه ${o.name}`, description: desc, alternates: { canonical: `${ownerPath(t, o)}/biography` }, openGraph: { title: `${o.name} — ${o.headline || kicker(t, o.role)}`, description: desc, images: img ? [img] : [] } };
}

// متن زندگی‌نامه: بند خالی = پاراگراف تازه، «## » = سرفصل، «> » = نقل‌قول
function Bio({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <>
      {blocks.map((b, i) => {
        if (b.startsWith("## ")) return <h3 key={i} className="pp-h">{b.slice(3)}</h3>;
        if (b.startsWith("> ")) return <blockquote key={i} className="pp-bq">{b.replace(/^> ?/gm, "")}</blockquote>;
        return <p key={i}>{b.split("\n").map((l, j) => <Fragment key={j}>{j > 0 && <br />}{l}</Fragment>)}</p>;
      })}
    </>
  );
}

function Stat({ n, label, icon }: { n: string; label: string; icon: ReactNode }) {
  return <div className="pp-stat"><span className="pp-si" aria-hidden>{icon}</span><b>{n}</b><span>{label}</span></div>;
}
const I = {
  works: <svg viewBox="0 0 24 24"><path d="M9 18V6l11-2v12M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3Zm11-2a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z" /></svg>,
  views: <svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>,
  fans: <svg viewBox="0 0 24 24"><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.3M15.5 4.2a3.5 3.5 0 0 1 0 6.6" /></svg>,
  since: <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>,
};

export default async function ProfilePage({ params, type }: ProfileProps & { type: ProfileType }) {
  const d = await load(type, decodeSlug((await params).slug));
  if (!d) notFound();
  const o = d.owner;
  const back = ownerPath(type, o);
  const [secHref, secName] = sectionOf(type, o.role);
  const photo = o.photo_url || o.avatar_url;
  const cover = o.cover_url || photo;
  const top = (d.top ?? []).map(normCard), latest = (d.latest ?? []).map(normCard).filter((c) => !top.slice(0, 4).some((t) => t.id === c.id));
  const meta = [o.city, o.era, o.born_year || o.died_year ? `${o.born_year ? faY(o.born_year) : "؟"} – ${o.died_year ? faY(o.died_year) : "؟"}` : ""].filter(Boolean);
  const links = (o.links ?? []).map((l) => ({ ...l, url: safeUrl(l.url) })).filter((l) => l.url) as PLink[];
  const gallery = o.gallery ?? [];
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const ld = {
    "@context": "https://schema.org", "@type": type === "hayat" ? "Organization" : "Person", name: o.name, description: (o.intro || o.short_bio || undefined),
    image: photo || undefined, url: `${site}${back}/biography`, jobTitle: type === "hayat" ? undefined : o.headline || kicker(type, o.role), sameAs: links.map((l) => l.url),
  };
  return (
    <article className={`ppg acc-${o.accent || "gold"}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(ld) }} />
      <nav className="pp-crumb" aria-label="مسیر">
        <Link href="/">خانه</Link><span aria-hidden>/</span><Link href={secHref}>{secName}</Link><span aria-hidden>/</span><Link href={back}>{o.name}</Link><span aria-hidden>/</span><span>زندگی‌نامه</span>
      </nav>

      <header className="pp-hero">
        <div className="pp-bg" aria-hidden>
          {cover && <div className={`pp-cover ${o.cover_url ? "" : "blur"}`} style={{ backgroundImage: `url(${cover})` }} />}
          <div className="pp-pattern" />
          <div className="pp-shade" />
        </div>
        {o.cover_url && <ImageZoom src={o.cover_url} alt={`کاور ${o.name}`} className="pp-cover-zoom"><span className="sr-only">نمایش کاور</span></ImageZoom>}
        <div className="pp-hin">
          <ImageZoom src={photo || undefined} alt={o.name} round className="pp-portrait-z">
            <span className="pp-portrait" style={photo ? { backgroundImage: `url(${photo})` } : undefined}>{!photo && (o.name.trim()[0] ?? "؟")}</span>
          </ImageZoom>
          <div className="pp-id">
            <span className="pp-kicker">{kicker(type, o.role)}</span>
            <h1>{o.name}</h1>
            {o.headline && <p className="pp-headline">{o.headline}</p>}
            {meta.length > 0 && <p className="pp-meta">{meta.join(" · ")}</p>}
            <div className="pp-act">
              <FollowButton type={type} id={Number(o.id)} next={`${back}/biography`} />
              {top.length > 0 && <PlayAll items={top} label="پخش برگزیده‌ها" />}
              <Link className="btn pp-ghost" href={back}>همه آثار</Link>
            </div>
          </div>
        </div>
      </header>

      <div className="pp-stats">
        <Stat n={fa(o.works)} label="اثر منتشرشده" icon={I.works} />
        <Stat n={fa(o.views)} label="بازدید" icon={I.views} />
        <Stat n={fa(o.followers)} label="دنبال‌کننده" icon={I.fans} />
        {o.first_year ? <Stat n={faY(o.first_year)} label="نخستین اثر در سایت" icon={I.since} /> : null}
      </div>

      <div className="pp-body">
        <div className="pp-main">
          {o.intro && <p className="pp-lead">{o.intro}</p>}
          {o.quote && (
            <figure className="pp-quote">
              <svg viewBox="0 0 32 24" aria-hidden><path d="M0 24V14C0 6 4 1 12 0l1 3C8 5 6 8 6 12h6v12H0Zm19 0V14c0-8 4-13 12-14l1 3c-5 2-7 5-7 9h6v12H19Z" /></svg>
              <blockquote>{o.quote}</blockquote>
              {o.quote_by && <figcaption>{o.quote_by}</figcaption>}
            </figure>
          )}
          {(o.bio || o.short_bio) && (
            <section className="pp-bio" aria-labelledby="pp-bio-h">
              <h2 id="pp-bio-h" className="pp-sec"><span>زندگی‌نامه</span></h2>
              <div className="pp-prose"><Bio text={o.bio || o.short_bio} /></div>
            </section>
          )}
          {o.timeline?.length > 0 && (
            <section aria-labelledby="pp-tl-h">
              <h2 id="pp-tl-h" className="pp-sec"><span>گاه‌شمار</span></h2>
              <ol className="pp-tl">
                {o.timeline.map((t, i) => <li key={i}><span className="pp-ty">{t.year}</span><p>{t.text}</p></li>)}
              </ol>
            </section>
          )}
        </div>

        {(o.facts?.length > 0 || links.length > 0) && (
          <aside className="pp-side">
            {o.facts?.length > 0 && (
              <section className="pp-card">
                <h2>در یک نگاه</h2>
                <dl className="pp-facts">{o.facts.map((f, i) => <div key={i}><dt>{f.k}</dt><dd>{f.v}</dd></div>)}</dl>
              </section>
            )}
            {links.length > 0 && (
              <section className="pp-card">
                <h2>پیوندها</h2>
                <div className="pp-links">{links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noopener noreferrer nofollow"><span>{l.label}</span><svg viewBox="0 0 24 24" aria-hidden><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" /></svg></a>)}</div>
              </section>
            )}
          </aside>
        )}
      </div>

      {gallery.length > 0 && (
        <section aria-labelledby="pp-gal-h">
          <h2 id="pp-gal-h" className="pp-sec"><span>گالری تصاویر</span></h2>
          <div className="pp-gal">
            {gallery.map((g, i) => (
              <ImageZoom key={i} gallery={gallery} index={i} alt={`${o.name} — تصویر ${fa(i + 1)}`} className="pp-gi">
                <span style={{ backgroundImage: `url(${g})` }} />
              </ImageZoom>
            ))}
          </div>
        </section>
      )}

      {top.length > 0 && (
        <section aria-labelledby="pp-top-h">
          <div className="pp-sec-row"><h2 id="pp-top-h" className="pp-sec"><span>آثار برگزیده</span></h2><Link href={`${back}${type === "artist" ? "?sort=popular" : ""}`} className="pp-more">همه آثار ‹</Link></div>
          <CardGrid>{top.map((c) => <MediaCard key={c.id} c={c} list={top} />)}</CardGrid>
        </section>
      )}
      {latest.length > 0 && (
        <section aria-labelledby="pp-new-h">
          <h2 id="pp-new-h" className="pp-sec"><span>تازه‌ترین آثار</span></h2>
          <CardGrid>{latest.slice(0, 4).map((c) => <MediaCard key={c.id} c={c} list={latest} />)}</CardGrid>
        </section>
      )}
    </article>
  );
}
