"use client";

import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { usePlayer } from "./context";

type Line = { t: number; text: string };
type Ly = { lines: Line[]; synced: boolean };
const cache = new Map<string, Ly>();
const none: Ly = { lines: [], synced: false };
const OFF_KEY = "p3-bar-ly-off";

export type BarLy = { cur: string | null; next: string | null; idle: boolean; has: boolean; hidden: boolean; setHidden: (v: boolean) => void; idx: number; lines: Line[] };

// مصرع جاری و بعدی متن زمان‌بندی‌شده اثر، برای نمایش داخل نوار پخش شیشه‌ای.
// متن ساده (بدون زمان‌بندی) اینجا نشان داده نمی‌شود و در صفحه اثر خوانده می‌شود.
export function useBarLyric(): BarLy {
  const p = usePlayer();
  const slug = p.current?.slug;
  const [ly, setLy] = useState<Ly>(none);
  const [hidden, setHiddenS] = useState(false);

  useEffect(() => { try { setHiddenS(localStorage.getItem(OFF_KEY) === "1"); } catch {} }, []);
  const setHidden = (v: boolean) => { setHiddenS(v); try { localStorage.setItem(OFF_KEY, v ? "1" : "0"); } catch {} };

  useEffect(() => {
    setLy(none);
    if (!slug) return;
    const hit = cache.get(slug);
    if (hit) { setLy(hit); return; }
    let live = true;
    clientFetch<Ly>(`/media/${slug}/lyrics`).then((d) => {
      if (!d) return;
      const all = (d.lines ?? []).filter((l) => l.text.trim());
      const timed = d.synced ? all.filter((l) => l.t >= 0) : [];
      const v = timed.length ? { lines: timed, synced: true } : { lines: all, synced: false };
      if (cache.size > 30) cache.delete(cache.keys().next().value as string);
      cache.set(slug, v);
      if (live) setLy(v);
    });
    return () => { live = false; };
  }, [slug]);

  const { lines, synced } = ly;
  if (!synced || !lines.length) return { cur: null, next: null, idle: true, has: false, hidden, setHidden, idx: -1, lines: [] };
  // کمی جلوتر تا مصرع هم‌زمان با شنیدن ظاهر شود
  const t = p.time + 0.15;
  let i = -1;
  for (let k = 0; k < lines.length && lines[k].t <= t; k++) i = k;
  const cur = i >= 0 ? lines[i] : null;
  const next = lines[i + 1] ?? null;
  // پیش از نخستین مصرع یا بعد از مکث طولانی پس از آخرین مصرع
  const idle = !cur || (!next && t - cur.t > 12);
  return { cur: idle ? null : cur!.text, next: next?.text ?? null, idle, has: true, hidden, setHidden, idx: idle && cur ? lines.length : i, lines };
}

// «غلتک» متن: مصرع جاری درشت و مصرع بعدی کم‌رنگ زیر آن. با رسیدن زمان مصرع بعد،
// مصرع جاری به بالا می‌رود و محو می‌شود و مصرع بعدی با بزرگ شدن جای آن را می‌گیرد.
// هر مصرع با شماره‌اش کلید می‌خورد تا همان عنصر جابه‌جا شود و انتقال نرم دیده شود.
export default function BarLyric({ ly }: { ly: BarLy }) {
  if (!ly.has || ly.hidden) return null;
  const { idx, lines } = ly;
  const shown = [idx - 1, idx, idx + 1].filter((k) => k >= 0 && k < lines.length);
  return (
    <div className="gbar-ly" aria-live="polite">
      <div className="gly-roll">
        {shown.map((k) => (
          <p key={k} className={k < idx ? "pv" : k === idx ? "cur" : "nx"} aria-hidden={k !== idx}>{lines[k].text}</p>
        ))}
        {!shown.length && <p className="nx">…</p>}
      </div>
    </div>
  );
}
