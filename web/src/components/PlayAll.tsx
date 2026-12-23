"use client";

import Icon from "./Icon";
import { usePlayer } from "./PlayerProvider";
import { Card } from "@/lib/types";

export default function PlayAll({ items, shuffle = false, label, small = false }: { items: Card[]; shuffle?: boolean; label?: string; small?: boolean }) {
  const p = usePlayer();
  const playable = items.filter((i) => i.kind === "audio");
  if (!playable.length) return null;
  return (
    <button className={`btn pri ${small ? "sm" : ""}`} onClick={() => {
      const list = shuffle ? [...playable].sort(() => Math.random() - 0.5) : playable;
      p.play(list[0], list);
    }}>
      <Icon name={shuffle ? "shuffle" : "play"} size={small ? 14 : 18} />{label ?? (shuffle ? "پخش تصادفی" : "پخش همه")}
    </button>
  );
}
