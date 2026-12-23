"use client";

import { useEffect, useState } from "react";
import { clientFetch, refreshSession } from "@/lib/client";
import { normCard } from "@/lib/types";
import Row from "./Row";

// ردیف «تازه‌های دنبال‌شده‌ها»؛ فقط برای کاربر واردشده
export default function HomeFeed() {
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    let alive = true;
    refreshSession().then(async (ok) => {
      if (!ok) return;
      const d = await clientFetch<{ items: any[] }>("/me/feed?limit=8");
      if (!alive) return;
      setItems(d?.items ?? []);
    });
    // «دوست ندارم» از منو، همان لحظه از ردیف‌ها کنار می‌رود
    const h = (e: Event) => {
      const { id, value } = (e as CustomEvent<{ id: number; value: number }>).detail;
      if (value === -1) setItems((c) => c.filter((x) => x.id !== id));
    };
    window.addEventListener("p3-feedback", h);
    return () => { alive = false; window.removeEventListener("p3-feedback", h); };
  }, []);
  return (
    <>
      {items.length > 0 && <Row title="تازه‌های دنبال‌شده‌ها" items={items.map(normCard)} href="/library?tab=feed" />}
    </>
  );
}
