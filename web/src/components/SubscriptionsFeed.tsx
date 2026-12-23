"use client";

import Link from "@/components/Link";
import { useCallback, useEffect, useState } from "react";
import { clientFetch, isAuthed, refreshSession } from "@/lib/client";
import { normCard, Card } from "@/lib/types";
import Avatar from "./Avatar";
import { AutoMore, CardGrid } from "./MediaGrid";
import MediaCard from "./MediaCard";

type F = { type: string; id: number; slug: string; name: string; avatar_url?: string };
const href = (f: F) => ({ artist: `/artists/${f.slug}`, poet: `/poets/${f.slug}`, hayat: `/heyat-ha/${f.slug}` } as Record<string, string>)[f.type] ?? `/categories/${f.slug}`;

// صفحه اشتراک‌ها: نوار کانال‌های دنبال‌شده و فید آثار تازه آن‌ها با «بیشتر»
export default function SubscriptionsFeed() {
  const [ready, setReady] = useState(false);
  const [follows, setFollows] = useState<F[]>([]);
  const [items, setItems] = useState<Card[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<"" | "audio" | "video">("");

  const load = useCallback(async (cur: number | null, reset: boolean) => {
    setBusy(true); setFailed(false);
    const d = await clientFetch<{ items: any[]; next_cursor: number | null }>(`/me/feed?limit=24${cur ? `&cursor=${cur}` : ""}`);
    setBusy(false);
    if (!d) { setFailed(true); return; }
    setItems((p) => (reset ? [] : p).concat(d.items.map(normCard)));
    setCursor(d.next_cursor);
  }, []);

  useEffect(() => {
    refreshSession().then(async () => {
      setReady(true);
      if (!isAuthed()) return;
      clientFetch<F[]>("/me/follows/details").then((d) => setFollows(d ?? []));
      load(null, true);
    });
  }, [load]);

  if (!ready) return <p className="muted">در حال بارگذاری…</p>;
  if (!isAuthed()) return (
    <div className="empty"><h2>اشتراک‌های شما</h2><p className="muted">برای دیدن تازه‌ترین آثار مداحان و هیئت‌هایی که دنبال می‌کنید، وارد شوید.</p><Link className="btn pri" href="/login?next=/subscriptions">ورود</Link></div>
  );
  const shown = kind ? items.filter((c) => c.kind === kind) : items;
  return (
    <>
      {follows.length > 0 && (
        <div className="subs-strip" aria-label="کانال‌های دنبال‌شده">
          {follows.filter((f) => ["artist", "poet", "hayat"].includes(f.type)).map((f) => (
            <Link key={`${f.type}${f.id}`} href={href(f)} className="subs-it"><Avatar name={f.name} src={f.avatar_url} id={f.id} size={56} /><small>{f.name}</small></Link>
          ))}
        </div>
      )}
      <nav className="chips" aria-label="نوع">
        {([["", "همه"], ["audio", "صوت"], ["video", "ویدئو"]] as const).map(([k, l]) => <button key={k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>{l}</button>)}
      </nav>
      <CardGrid>{shown.map((c) => <MediaCard key={c.id} c={c} list={shown} />)}</CardGrid>
      {!shown.length && !busy && <div className="empty"><p className="muted">{follows.length ? "هنوز اثر تازه‌ای نیست." : "هنوز کسی را دنبال نکرده‌اید. از صفحه هر مداح «دنبال کردن» را بزنید."}</p><Link className="btn" href="/artists">دیدن مداحان</Link></div>}
      <AutoMore active={cursor !== null && !failed} busy={busy} onMore={() => load(cursor, false)} />
      {failed && <p><button className="btn" onClick={() => load(cursor, false)}>تلاش دوباره</button></p>}
    </>
  );
}
