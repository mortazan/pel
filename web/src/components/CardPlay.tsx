"use client";

import Icon from "./Icon";
import { usePlayer } from "./PlayerProvider";
import { Card } from "@/lib/types";

// دکمه پخش سریع روی کارت اثر صوتی؛ با پخش از یک فهرست، بقیه فهرست هم در صف می‌آید
export default function CardPlay({ card, list }: { card: Card; list?: Card[] }) {
  const p = usePlayer();
  if (card.kind !== "audio") return null;
  const on = p.current?.id === card.id && p.playing;
  return (
    <button className={`qp ${on ? "on" : ""}`} aria-label={`${on ? "توقف" : "پخش"} ${card.title}`}
      onClick={() => (p.current?.id === card.id ? p.toggle() : p.play(card, (list ?? [card]).filter((c) => c.kind === "audio")))}>
      <Icon name={on ? "pause" : "play"} size={15} />
    </button>
  );
}
