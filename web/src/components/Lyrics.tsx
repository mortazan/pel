"use client";

import { centerInBox } from "@/lib/scrollbox";
import { useEffect, useRef, useState } from "react";
import { clientFetch } from "@/lib/client";
import { usePlayer } from "./PlayerProvider";

type Line = { t: number; text: string };

export default function Lyrics({ slug, mediaId }: { slug: string; mediaId: number }) {
  const p = usePlayer();
  const [lines, setLines] = useState<Line[]>([]);
  const [synced, setSynced] = useState(false);
  const [size, setSize] = useState(18);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    clientFetch<{ lines: Line[]; synced: boolean }>(`/media/${slug}/lyrics`).then((d) => {
      if (d) { setLines(d.lines ?? []); setSynced(!!d.synced); }
    });
  }, [slug]);

  const active = p.current?.id === mediaId && synced ? lines.reduce((a, l, i) => (l.t >= 0 && l.t <= p.time ? i : a), -1) : -1;

  useEffect(() => {
    if (active < 0) return;
    centerInBox(box.current, `[data-i="${active}"]`);
  }, [active]);

  if (!lines.length) return null;
  return (
    <section className="lyrics">
      <div className="sec">
        <h2>متن</h2>
        <span className="fs">
          <button aria-label="کوچک‌تر" onClick={() => setSize((s) => Math.max(14, s - 2))}>−</button>
          <button aria-label="بزرگ‌تر" onClick={() => setSize((s) => Math.min(34, s + 2))}>+</button>
          <button onClick={() => navigator.clipboard.writeText(lines.map((l) => l.text).join("\n"))}>کپی</button>
        </span>
      </div>
      <div ref={box} className="lbox" style={{ fontSize: size }}>
        {lines.map((l, i) => (
          <p key={i} data-i={i} className={i === active ? "on" : ""}
            onClick={() => l.t >= 0 && p.current?.id === mediaId && p.seek(l.t)}>{l.text}</p>
        ))}
      </div>
    </section>
  );
}
