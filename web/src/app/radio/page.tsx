"use client";

import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { Card, normCard } from "@/lib/types";
import { usePlayer } from "@/components/PlayerProvider";
import Icon from "@/components/Icon";

export default function Radio() {
  const p = usePlayer();
  const [stations, setStations] = useState<{ slug: string; title: string }[] | null>(null);
  const [now, setNow] = useState("");
  useEffect(() => { clientFetch<any[]>("/playlists/smart").then((d) => setStations(d ?? [])); }, []);

  async function start(slug: string, title: string) {
    const d = await clientFetch<{ items: any[] }>(`/playlists/smart/${slug}`);
    const list: Card[] = (d?.items ?? []).map(normCard).filter((c) => c.kind === "audio").sort(() => Math.random() - 0.5);
    if (!list.length) { setNow("این ایستگاه فعلاً قطعه صوتی ندارد."); return; }
    setNow(`در حال پخش: ${title}`);
    p.play(list[0], list);
  }

  return (
    <>
      <div className="sec"><h2>رادیوی شخصی</h2></div>
      <p className="muted">یک ایستگاه انتخاب کنید تا آثار آن مجموعه به‌صورت تصادفی و پیوسته پخش شود. پخش با تغییر صفحه قطع نمی‌شود.</p>
      {now && <p role="status" style={{ margin: "12px 0" }}>{now}</p>}
      {stations === null && <p className="muted">در حال بارگذاری…</p>}
      {stations?.length === 0 && <p className="muted">هنوز ایستگاهی تعریف نشده است.</p>}
      <div className="arow">
        {stations?.map((s) => (
          <button key={s.slug} className="ar" onClick={() => start(s.slug, s.title)} style={{ textAlign: "start" }}>
            <Icon name="audio" /><b>{s.title}</b>
          </button>
        ))}
      </div>
    </>
  );
}
