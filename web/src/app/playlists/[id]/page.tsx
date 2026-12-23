"use client";

import Link from "@/components/Link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { clientFetch, refreshSession } from "@/lib/client";
import { Card, normCard } from "@/lib/types";
import { fmtDur } from "@/lib/format";
import { foldFa } from "@/lib/fold";
import { wq } from "@/lib/watch-queue";
import { usePlayer } from "@/components/PlayerProvider";
import PlayAll from "@/components/PlayAll";
import QueueAll from "@/components/QueueAll";
import SortList from "@/components/SortList";
import { ListArt } from "@/components/ListCard";
import MediaMenu from "@/components/menu/MediaMenu";
import Icon from "@/components/Icon";

type PL = { title: string; description?: string; cover_url?: string; cover_style?: string; curated?: boolean; visibility: "private" | "link" | "public"; items: any[]; share_token?: string };
const VIS = { private: "خصوصی", link: "فقط با لینک", public: "عمومی" };

function View() {
  const { id } = useParams<{ id: string }>();
  const token = useSearchParams().get("token");
  const router = useRouter();
  const p = usePlayer();
  const [pl, setPl] = useState<PL | null>(null);
  const [items, setItems] = useState<Card[]>([]);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    await refreshSession();
    const d = await clientFetch<PL>(`/playlists/${id}${token ? `?token=${token}` : ""}`);
    if (!d) { setErr("این پلی‌لیست وجود ندارد یا اجازه دیدنش را ندارید."); return; }
    setPl(d); setTitle(d.title); setItems(d.items.map(normCard));
  }, [id, token]);
  useEffect(() => { load(); }, [load]);

  if (err) return <p className="muted">{err}</p>;
  if (!pl) return <p className="muted">در حال بارگذاری…</p>;
  const owner = !!pl.share_token;
  const total = items.reduce((s, c) => s + (c.duration_sec ?? 0), 0);
  const k = foldFa(q);
  const shown = k ? items.filter((c) => foldFa(`${c.title} ${c.artist?.name ?? ""}`).includes(k)) : items;
  const videos = items.filter((c) => c.kind === "video");
  const covers = items.map((c) => c.cover_url).filter(Boolean).slice(0, 4) as string[];

  const reorder = async (next: Card[]) => {
    setItems(next);
    await clientFetch(`/me/playlists/${id}/order`, { method: "PUT", body: JSON.stringify({ media_ids: next.map((c) => c.id) }) });
  };
  const watchAll = () => {
    wq.addMany(videos.slice(1).map((c) => ({ k: "v" as const, id: c.id, slug: c.slug, title: c.title, cover: c.cover_url, artist: c.artist?.name })));
    router.push(`/m/${videos[0].slug}?autoplay=1`);
  };

  const row = (c: Card) => {
    const on = p.current?.id === c.id;
    return (
      <div className={`pl-row ${on ? "on" : ""}`}>
        <div className="pl-thumb g3" style={c.cover_url ? { backgroundImage: `url(${c.cover_url})` } : undefined}>
          {c.kind === "audio" ? (
            <button type="button" aria-label={`پخش ${c.title}`} onClick={() => (on ? p.toggle() : p.play(c, items))}><Icon name={on && p.playing ? "pause" : "play"} size={18} /></button>
          ) : (
            <Link href={`/m/${c.slug}?autoplay=1`} aria-label={`تماشای ${c.title}`}><Icon name="play" size={18} /></Link>
          )}
        </div>
        <div className="pl-info">
          <Link href={`/m/${c.slug}`}>{c.title}</Link>
          <small>{[c.artist?.name, c.kind === "video" ? "ویدئو" : "صوت", c.duration_sec ? fmtDur(c.duration_sec) : ""].filter(Boolean).join(" · ")}</small>
        </div>
      </div>
    );
  };

  return (
    <>
      <section className="pl-hero">
        <div className="pl-stack"><ListArt cover={pl.cover_url} covers={covers} id={Number(id)} style={pl.cover_style} title={pl.title} /></div>
        <div className="pl-hero-txt">
          <small className="pl-kicker">لیست پخش</small>
          {owner ? <input className="h-input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="نام پلی‌لیست"
            onBlur={() => title.trim() && title !== pl.title && clientFetch(`/me/playlists/${id}`, { method: "PUT", body: JSON.stringify({ title }) })} /> : <h1>{pl.title}</h1>}
          {pl.description && <p>{pl.description}</p>}
          <p className="muted">{items.length.toLocaleString("fa-IR")} اثر · {fmtDur(total)}{pl.curated ? "" : ` · ${VIS[pl.visibility]}`}</p>
          <div className="row-btns">
            <PlayAll items={items} /><PlayAll items={items} shuffle />
            {videos.length > 0 && <button type="button" className="btn" onClick={watchAll}><Icon name="video" size={18} />تماشای ویدئوها</button>}
            {items.length > 0 && <QueueAll getCards={() => shown} label={k ? "افزودن یافته‌ها به صف" : "افزودن همه به صف"} />}
            {owner && <>
              <select value={pl.visibility} aria-label="سطح دسترسی" onChange={async (e) => { await clientFetch(`/me/playlists/${id}`, { method: "PUT", body: JSON.stringify({ visibility: e.target.value }) }); load(); }}>
                {Object.entries(VIS).map(([key, v]) => <option key={key} value={key}>{v}</option>)}
              </select>
              {pl.visibility !== "private" && <button className="btn" onClick={() => {
                const u = `${location.origin}/playlists/${id}${pl.visibility === "link" ? `?token=${pl.share_token}` : ""}`;
                navigator.clipboard.writeText(u); alert("لینک کپی شد");
              }}>کپی لینک اشتراک</button>}
              <button className="btn danger" onClick={async () => { if (confirm("پلی‌لیست حذف شود؟")) { await clientFetch(`/me/playlists/${id}`, { method: "DELETE" }); router.push("/library"); } }}>حذف</button>
            </>}
          </div>
        </div>
      </section>
      {items.length === 0 && <p className="muted" style={{ marginTop: 24 }}>این پلی‌لیست خالی است. از صفحه هر اثر می‌توانید آن را اضافه کنید.</p>}
      {items.length > 1 && (
        <input type="search" className="pl-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در این لیست…" aria-label="جست‌وجو در این لیست" />
      )}
      {k && !shown.length && <p className="muted">موردی پیدا نشد.</p>}
      <SortList items={shown} idOf={(c) => c.id} onReorder={reorder} disabled={!owner || !!k} render={row}
        extra={(c) => (owner ? (
          <button type="button" className="del" aria-label="حذف از لیست" title="حذف از لیست" onClick={async () => { await clientFetch(`/me/playlists/${id}/items/${c.id}`, { method: "DELETE" }); load(); }}><Icon name="trash" size={16} /></button>
        ) : <MediaMenu card={c} />)} />
    </>
  );
}

export default function PlaylistPage() {
  return <Suspense fallback={null}><View /></Suspense>;
}
