"use client";

// افزودن یک‌جای چند اثر به صف: صوت‌ها به صف پخش و ویدئوها به صف تماشا
import { useState } from "react";
import Icon from "./Icon";
import { usePlayer } from "./PlayerProvider";
import { wq } from "@/lib/watch-queue";
import type { Card } from "@/lib/types";

const fa = (n: number) => n.toLocaleString("fa-IR");

export default function QueueAll({ getCards, label = "افزودن همه به صف" }: { getCards: () => Card[] | Promise<Card[]>; label?: string }) {
  const p = usePlayer();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function run() {
    setBusy(true); setMsg("");
    try {
      const cards = await getCards();
      const audio = cards.filter((c) => c.kind === "audio");
      const video = cards.filter((c) => c.kind === "video");
      const a = audio.length ? p.enqueueMany(audio) : 0;
      const v = video.length ? wq.addMany(video.map((c) => ({ k: "v" as const, id: c.id, slug: c.slug, title: c.title, cover: c.cover_url, artist: c.artist?.name }))) : 0;
      const parts = [a ? `${fa(a)} صوت به صف پخش` : "", v ? `${fa(v)} ویدئو به صف تماشا` : ""].filter(Boolean);
      setMsg(parts.length ? `${parts.join(" و ")} اضافه شد.` : "همه این موارد از قبل در صف هستند.");
    } catch {
      setMsg("افزودن به صف ناموفق بود؛ دوباره تلاش کنید.");
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(""), 5000);
    }
  }

  return (
    <span className="qall">
      <button type="button" className="btn" disabled={busy} onClick={run}><Icon name="queue" size={18} />{busy ? "در حال افزودن…" : label}</button>
      {msg && <span role="status" className="qall-msg">{msg}</span>}
    </span>
  );
}
