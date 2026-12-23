"use client";

import { useEffect, useState } from "react";
import { clientFetch, refreshSession } from "@/lib/client";
import { seenCounts } from "@/lib/interests";
import { categoryPath } from "@/lib/paths";
import { normCard } from "@/lib/types";
import Row from "./Row";
import MediaGrid from "./MediaGrid";

export type SmartData = { active?: { slug: string; name: string }[]; personalized: boolean; sections: { title: string; slug: string; items: any[] }[]; for_you: any[] };

// ردیف‌های هوشمند: اول مناسبت‌های نزدیک به امروز، بعد پیشنهاد بر پایه علاقه بازدیدکننده.
// نسخه سرور (بدون علاقه) فوری نشان داده می‌شود و سپس با سابقه همین مرورگر شخصی می‌شود.
export default function SmartHome({ initial, kind = "", occasionsOnly = false, grid = false }: { initial: SmartData | null; kind?: string; occasionsOnly?: boolean; grid?: boolean }) {
  const [data, setData] = useState<SmartData | null>(initial);
  useEffect(() => {
    let alive = true;
    refreshSession().then(async () => {
      const d = await clientFetch<SmartData>("/smart", { method: "POST", body: JSON.stringify({ seen: seenCounts(), kind, occasions_only: occasionsOnly }) });
      if (alive && d?.sections) setData(d);
    });
    // «دوست ندارم» از منو، همان لحظه از ردیف‌ها کنار می‌رود
    const h = (e: Event) => {
      const { id, value } = (e as CustomEvent<{ id: number; value: number }>).detail;
      const drop = (xs: any[]) => xs.filter((x) => x.id !== id);
      if (value === -1) setData((c) => c && { ...c, for_you: drop(c.for_you), sections: c.sections.map((s) => ({ ...s, items: drop(s.items) })) });
    };
    window.addEventListener("p3-feedback", h);
    return () => { alive = false; window.removeEventListener("p3-feedback", h); };
  }, [kind, occasionsOnly]);
  if (!data) return null;
  // با تغییر ترتیب، ردیف از نو ساخته می‌شود تا پیمایش از اولین مورد شروع شود
  const order = (xs: any[]) => xs.map((x) => x.id).join(",");
  // در صفحه‌های داخلی کاروسل نداریم: همان موارد به صورت شبکه
  if (grid) {
    return (
      <>
        {data.sections.map((s) => s.items.length > 0 && <MediaGrid key={`${s.slug}:${order(s.items)}`} title={`پربازدیدترین‌های ${s.title}`} items={s.items.slice(0, 8)} noPicker />)}
      </>
    );
  }
  return (
    <>
      {data.sections.map((s) => s.items.length > 0 && <Row key={`${s.slug}:${order(s.items)}`} title={`پربازدیدترین‌های ${s.title}`} items={s.items.map(normCard)} icon="sparkle" href={categoryPath(s.slug, "occasion")} playAll={kind !== "video"} />)}
      {data.for_you.length > 0 && <Row key={order(data.for_you)} icon="heart" title={data.personalized ? "پیشنهاد امروز برای شما" : "انتخاب امروز"} items={data.for_you.map(normCard)} />}
    </>
  );
}
