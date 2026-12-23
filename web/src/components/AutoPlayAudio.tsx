"use client";

import { useEffect } from "react";
import { usePlayer } from "./PlayerProvider";
import { Card } from "@/lib/types";
import { parseT } from "@/lib/time";

// با باز شدن صفحه اثر صوتی، پخش خودکار شروع می‌شود (اگر مرورگر اجازه دهد)
export default function AutoPlayAudio({ card, list }: { card: Card; list?: Card[] }) {
  const p = usePlayer();
  useEffect(() => {
    // یک گام عقب‌تر تا پخش‌کننده در بارگذاری مستقیم صفحه آماده شده باشد
    const id = setTimeout(() => {
      if (p.current?.id === card.id) { if (!p.playing) p.toggle(); return; }
      const t = parseT(new URLSearchParams(window.location.search).get("t"));
      p.play(card, list, t > 0 ? t : undefined);
    }, 60);
    return () => clearTimeout(id);
  }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
