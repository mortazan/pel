import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import { safeJson } from "@/lib/seo";
import ReelsFeed, { Reel } from "@/components/reels/ReelsFeed";

export const revalidate = 120;
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await apiGet<Reel>(`/reels/${(await params).slug}`, 120);
  if (!r) return { title: "یافت نشد" };
  const title = r.caption ? r.caption.slice(0, 70) : `${r.media_title}${r.artist ? " | " + r.artist : ""}`;
  const desc = `ریلز ${r.media_title}${r.artist ? " با نوای " + r.artist : ""}`.slice(0, 160);
  return {
    title, description: desc, alternates: { canonical: `/reels/${r.slug}` },
    openGraph: { title, description: desc, type: "video.other", images: r.cover_url ? [r.cover_url] : [], videos: [{ url: r.video_url_sd || r.video_url }] },
    twitter: { card: "summary_large_image", title, description: desc, images: r.cover_url ? [r.cover_url] : [] },
  };
}

export default async function ReelPage({ params }: Props) {
  const { slug } = await params;
  const r = await apiGet<Reel>(`/reels/${slug}`, 120);
  if (!r) notFound();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const ld = {
    "@context": "https://schema.org", "@type": "VideoObject", name: r.caption || r.media_title, description: r.caption || r.media_title,
    thumbnailUrl: r.cover_url || undefined, contentUrl: r.video_url, url: `${site}/reels/${r.slug}`,
    duration: r.duration_sec ? `PT${Math.floor(r.duration_sec / 60)}M${Math.round(r.duration_sec % 60)}S` : undefined,
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(ld) }} />
      <ReelsFeed initial={r} />
    </>
  );
}
