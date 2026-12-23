"use client";

import Link from "@/components/Link";
import { useMemo, useState } from "react";

export type Entry = { id: number; slug: string; name: string; avatar_url?: string; sub?: string; works?: number; group?: string };

const norm = (s: string) => s.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u064B-\u065F\u0640\u200c]/g, "").toLowerCase();

export default function Directory({ items, base, placeholder, groups }: { items: Entry[]; base: string; placeholder: string; groups?: string[] }) {
  const [q, setQ] = useState("");
  const [g, setG] = useState("");
  const list = useMemo(() => {
    const n = norm(q.trim());
    return items.filter((x) => (!g || x.group === g) && (!n || norm(x.name).includes(n)));
  }, [items, q, g]);
  return (
    <>
      <input className="dir-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {groups && groups.length > 0 && (
        <div className="chips">
          <button className={`chip ${g === "" ? "on" : ""}`} onClick={() => setG("")}>همه</button>
          {groups.map((x) => <button key={x} className={`chip ${g === x ? "on" : ""}`} onClick={() => setG(x)}>{x}</button>)}
        </div>
      )}
      {list.length === 0 && <p className="muted">موردی پیدا نشد.</p>}
      <div className="arow">
        {list.map((x) => (
          <Link key={x.id} href={`${base}/${x.slug}`} className="ar">
            <div className={`cv g${(x.id % 5) + 1}`} style={x.avatar_url ? { backgroundImage: `url(${x.avatar_url})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined} />
            <div><b>{x.name}</b>{(x.sub || x.works !== undefined) && <><br /><small className="muted">{[x.sub, x.works ? `${x.works.toLocaleString("fa-IR")} اثر` : ""].filter(Boolean).join(" · ")}</small></>}</div>
          </Link>
        ))}
      </div>
    </>
  );
}
