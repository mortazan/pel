"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";
import { usePlayer } from "./PlayerProvider";
import { clientFetch } from "@/lib/client";
import { normCard } from "@/lib/types";

// پخش مستقیم یک لیست از روی کارت: آثار صوتی در پخش‌کننده می‌آیند؛ اگر لیست فقط ویدئو داشت، صفحه لیست باز می‌شود
export default function ListPlay({ id, title, big = false }: { id: number; title: string; big?: boolean }) {
  const p = usePlayer();
  const r = useRouter();
  const [busy, setBusy] = useState(false);
  async function go() {
    if (busy) return;
    setBusy(true);
    const d = await clientFetch<{ items: any[] }>(`/playlists/${id}`);
    setBusy(false);
    const items = (d?.items ?? []).map(normCard).filter((c) => c.kind === "audio");
    if (items.length) p.play(items[0], items);
    else r.push(`/playlists/${id}`);
  }
  if (big) return <button className="btn pri sm" onClick={go} disabled={busy}><Icon name="play" size={15} />پخش لیست</button>;
  return (
    <button className={`qp lp ${busy ? "busy" : ""}`} aria-label={`پخش لیست ${title}`} onClick={go}>
      <Icon name="play" size={15} />
    </button>
  );
}
