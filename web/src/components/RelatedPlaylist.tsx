"use client";

import Link from "@/components/Link";
import { useEffect, useMemo, useState } from "react";
import { normCard, RelCard } from "@/lib/types";
import { clientFetch, isAdmin } from "@/lib/client";
import { foldFa } from "@/lib/fold";
import QueueAll from "./QueueAll";
import { fmtDur } from "@/lib/format";
import { usePlayer } from "./PlayerProvider";
import Icon from "./Icon";

const why = (r: RelCard) =>
  ({ pin: "انتخاب ویراستار", tags: `${(r.n ?? 1).toLocaleString("fa-IR")} برچسب مشترک`, artist: "همین مداح", poet: "همین شاعر", hayat: "همین هیئت", cat: "موضوع مشابه" } as Record<string, string>)[r.why ?? ""] ?? "";

// پلی‌لیست هوشمند کنار پخش: برای صوت با «پخش همه» یکپارچه با پلیر، برای ویدئو با پیوند به ادامه.
export default function RelatedPlaylist({ items, currentId, currentKind }: { items: RelCard[]; currentId: number; currentKind: "audio" | "video" }) {
  const p = usePlayer();
  const kinds = useMemo(() => new Set(items.map((i) => i.kind)), [items]);
  const [tab, setTab] = useState<"same" | "all" | "audio" | "video">("same");
  const shown = useMemo(() => {
    if (tab === "all") return items;
    const k = tab === "same" ? currentKind : tab;
    // مواردی که مدیر خودش چیده (pin) در هر حالت با همان ترتیب دیده می‌شوند
    const f = items.filter((i) => i.kind === k || i.why === "pin");
    return f.length ? f : items;
  }, [items, tab, currentKind]);
  // جست‌وجو: اول در همین فهرست (فوری)، بعد در بقیه آثار سایت
  const [q, setQ] = useState("");
  const k = foldFa(q);
  const kindQ = tab === "all" ? "" : tab === "same" ? currentKind : tab;
  const [more, setMore] = useState<{ key: string; items: RelCard[]; failed?: boolean } | null>(null);
  const key = `${kindQ}|${k}`;
  useEffect(() => {
    if (k.length < 2) return;
    let off = false;
    const t = setTimeout(async () => {
      const d = await clientFetch<{ hits: any[] }>(`/search?q=${encodeURIComponent(q.trim())}${kindQ ? `&kind=${kindQ}` : ""}`);
      if (!off) setMore({ key: `${kindQ}|${k}`, items: (d?.hits ?? []).map(normCard), failed: !d });
    }, 300);
    return () => { off = true; clearTimeout(t); };
  }, [k, kindQ]); // eslint-disable-line react-hooks/exhaustive-deps

  // مدیر از همین‌جا به ویرایش فهرست می‌رود
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    const f = () => setAdmin(isAdmin());
    f();
    window.addEventListener("p3-auth", f);
    return () => window.removeEventListener("p3-auth", f);
  }, []);

  if (!items.length && !admin) return null;
  const local = k ? shown.filter((i) => foldFa(`${i.title} ${i.artist?.name ?? ""}`).includes(k)) : shown;
  const listed = new Set([currentId, ...local.map((i) => i.id)]);
  const ready = k.length >= 2 && more?.key === key;
  const found = ready ? more.items.filter((i) => !listed.has(i.id)) : [];
  const results = [...local, ...found];
  const audios = results.filter((i) => i.kind === "audio");
  const both = kinds.size > 1;

  const row = (r: RelCard, i: number) => {
    const on = p.current?.id === r.id;
    return (
      <li key={r.id} className={on ? "on" : ""}>
        <Link href={`/m/${r.slug}`} className="rel-it" aria-current={r.id === currentId ? "true" : undefined}>
          <span className="rel-n">{(i + 1).toLocaleString("fa-IR")}</span>
          <span className={`rel-cv g${(r.id % 5) + 1}`} style={r.cover_url ? { backgroundImage: `url(${r.cover_url})` } : undefined}>
            <span className="rel-k">{r.kind === "audio" ? "صوت" : "ویدئو"}</span>
          </span>
          <span className="rel-t">
            <b>{r.title}</b>
            <small>{r.artist?.name}{r.duration_sec ? ` · ${fmtDur(r.duration_sec)}` : ""}</small>
            {why(r) && <em>{why(r)}</em>}
          </span>
        </Link>
        {r.kind === "audio" && (
          <button className="rel-p" aria-label={on && p.playing ? "توقف" : `پخش ${r.title}`} onClick={() => (on ? p.toggle() : p.play(r, audios))}>
            <Icon name={on && p.playing ? "pause" : "play"} size={16} />
          </button>
        )}
      </li>
    );
  };

  return (
    <section className="rel" aria-label="پلی‌لیست مرتبط">
      <header className="rel-h">
        <h2>پلی‌لیست مرتبط <small>{results.length.toLocaleString("fa-IR")}</small></h2>
        {admin && <Link className="rel-edit" href={`/admin/media/${currentId}#related`}>ویرایش</Link>}
        {audios.length > 1 && (
          <button className="btn pri" onClick={() => p.play(audios[0], audios)}><Icon name="play" size={16} />پخش همه</button>
        )}
      </header>
      <input type="search" className="rel-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو…" aria-label="جست‌وجو در پلی‌لیست و آثار دیگر" />
      {k && results.length > 0 && <div className="rel-all"><QueueAll getCards={() => results} /></div>}
      {both && (
        <div className="rel-tabs" role="tablist">
          {([["same", currentKind === "audio" ? "صوت‌ها" : "ویدئوها"], ["all", "همه"]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      )}
      <ol className="rel-list">
        {local.map(row)}
        {found.length > 0 && <li className="rel-sep">در آثار دیگر</li>}
        {found.map((r, i) => row(r, local.length + i))}
        {k && !results.length && (
          <li className="rel-none" role="status">{k.length < 2 ? "دست‌کم دو حرف بنویسید." : !ready ? "در حال جست‌وجو…" : more.failed ? "جست‌وجو ناموفق بود." : "موردی پیدا نشد."}</li>
        )}
      </ol>
    </section>
  );
}
