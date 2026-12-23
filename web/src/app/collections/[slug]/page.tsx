import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import { normCard } from "@/lib/types";
import { fmtDur } from "@/lib/format";
import MediaGrid from "@/components/MediaGrid";
import PlayAll from "@/components/PlayAll";

export const revalidate = 120;
type Data = { title: string; items: any[]; total_duration_sec: number };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const d = await apiGet<Data>(`/playlists/smart/${(await params).slug}`, 120);
  return { title: d?.title ?? "مجموعه" };
}

export default async function Collection({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await apiGet<Data>(`/playlists/smart/${slug}`, 120);
  if (!d) notFound();
  const items = d.items.map(normCard);
  return (
    <>
      <section className="hero">
        <h1>{d.title}</h1>
        <p className="muted">{items.length.toLocaleString("fa-IR")} اثر · {fmtDur(d.total_duration_sec)}</p>
        <div className="row-btns"><PlayAll items={items} /><PlayAll items={items} shuffle /></div>
      </section>
      <MediaGrid title="آثار" items={d.items} />
    </>
  );
}
