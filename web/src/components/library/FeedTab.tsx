"use client";

import { AutoMore, CardGrid } from "@/components/MediaGrid";
import Link from "@/components/Link";
import { useCallback, useEffect, useRef, useState } from "react";
import { clientFetch } from "@/lib/client";
import { normCard } from "@/lib/types";
import MediaCard from "@/components/MediaCard";
import FollowButton from "@/components/FollowButton";
import { SkelCards } from "@/components/Skeleton";

type Item = any;
type Resp = { items: Item[]; next_cursor: number | null; seen?: number; latest?: number };
type Sugg = { id: number; slug: string; name: string };

export const reasons = (x: Item): string[] => [
  x.r_artist && x.artist ? `از مداح ${x.artist}` : "",
  x.r_poet && x.poet ? `شعر ${x.poet}` : "",
  x.r_hayat && x.hayat ? `هیئت ${x.hayat}` : "",
  x.r_cat ? `موضوع ${x.r_cat}` : "",
].filter(Boolean);

export default function FeedTab({ hasFollows }: { hasFollows: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [seen, setSeen] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(false);
  const [sugg, setSugg] = useState<{ artists: Sugg[]; poets: Sugg[]; hayats: Sugg[] } | null>(null);
  const marked = useRef(false);

  const load = useCallback(async (cursor?: number) => {
    setLoading(true);
    const d = await clientFetch<Resp>(`/me/feed${cursor ? `?cursor=${cursor}` : ""}`);
    setLoading(false);
    if (!d) { setErr(true); return; }
    setItems((prev) => (cursor ? [...prev, ...d.items] : d.items));
    setNext(d.next_cursor);
    if (!cursor) {
      setSeen(d.seen ?? 0);
      if (d.latest && !marked.current) {
        marked.current = true;
        const latest = d.latest;
        // بعد از کمی ماندن در صفحه، «خوانده‌شده» ثبت می‌شود تا نشان تازه‌ها از نوار بالا برداشته شود
        setTimeout(async () => { await clientFetch("/me/feed/seen", { method: "PUT", body: JSON.stringify({ id: latest }) }); window.dispatchEvent(new Event("p3-feed-seen")); }, 2500);
      }
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // پیشنهاد دنبال کردن برای کسی که هنوز چیزی دنبال نکرده
  useEffect(() => {
    if (hasFollows) return;
    Promise.all([clientFetch<Sugg[]>("/artists"), clientFetch<Sugg[]>("/poets"), clientFetch<Sugg[]>("/hayats")]).then(([a, p, h]) =>
      setSugg({ artists: (a ?? []).slice(0, 6), poets: (p ?? []).slice(0, 6), hayats: (h ?? []).slice(0, 6) }));
  }, [hasFollows]);

  if (loading && items.length === 0 && !err) return <div role="status" aria-label="در حال بارگذاری"><SkelCards n={8} /></div>;
  if (err && !items.length) return <p role="alert" style={{ color: "#ff8a8d" }}>دریافت خوراک ناموفق بود. کمی بعد دوباره تلاش کنید.</p>;

  if (!loading && items.length === 0) {
    return (
      <section className="panel">
        {hasFollows ? (
          <>
            <b>هنوز اثر تازه‌ای از دنبال‌شده‌هایتان منتشر نشده است.</b>
            <p className="muted">با انتشار آثار جدید، اینجا نمایش داده می‌شود.</p>
          </>
        ) : (
          <>
            <b>خوراک شما خالی است</b>
            <p className="muted">مداحان، شاعران، هیئت‌ها و موضوع‌هایی را دنبال کنید تا تازه‌ترین آثارشان اینجا بیاید.</p>
            {sugg && (["artists", "poets", "hayats"] as const).map((k) => sugg[k].length > 0 && (
              <div key={k}>
                <div className="sec"><h2>{k === "artists" ? "مداحان" : k === "poets" ? "شاعران" : "هیئت‌ها"}</h2><Link href={`/${k}`}>مشاهده همه ‹</Link></div>
                <div className="arow">
                  {sugg[k].map((s) => (
                    <div key={s.id} className="ar" style={{ justifyContent: "space-between" }}>
                      <Link href={`/${k}/${s.slug}`}><b>{s.name}</b></Link>
                      <FollowButton type={k === "artists" ? "artist" : k === "poets" ? "poet" : "hayat"} id={Number(s.id)} next="/library?tab=feed" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </section>
    );
  }

  return (
    <>
      <CardGrid>
        {items.map((x) => {
          const isNew = seen > 0 && Number(x.id) > seen;
          const rs = reasons(x);
          return (
            <div key={x.id} className="sx-hit">
              <div className="feed-card">{isNew && <span className="new-badge">جدید</span>}<MediaCard c={normCard(x)} /></div>
              {rs.length > 0 && <p className="muted feed-why">{rs.slice(0, 2).join(" · ")}</p>}
            </div>
          );
        })}
      </CardGrid>
      {err && <p><button className="btn" onClick={() => { setErr(false); if (next) load(next); }}>تلاش دوباره</button></p>}
      <AutoMore active={!!next && !err} busy={loading} onMore={() => next && load(next)} />
    </>
  );
}
