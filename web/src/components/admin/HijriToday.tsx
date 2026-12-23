"use client";

import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { aPut } from "@/lib/admin";
import { faNum, HIJRI_MONTHS } from "@/lib/calendar";
import { Section } from "@/components/admin/ui";

type H = { offset: number; today: { y: number; m: number; d: number } };

// تاریخ قمری امروز که سایت بر اساس آن مناسبت‌ها را نشان می‌دهد، با امکان تصحیح
export default function HijriToday() {
  const [h, setH] = useState<H | null>(null);
  const [msg, setMsg] = useState("");
  const load = () => clientFetch<H>("/admin/hijri").then(setH);
  useEffect(() => { load(); }, []);
  if (!h) return null;
  async function save(offset: number) {
    const ok = await aPut("/admin/hijri", { offset });
    setMsg(ok ? "ذخیره شد." : "ذخیره نشد.");
    load();
  }
  return (
    <Section title="تاریخ قمری امروز">
      <p><b>{faNum(h.today.d)} {HIJRI_MONTHS[h.today.m - 1]} {faNum(h.today.y)}</b></p>
      <p className="muted">اگر با تقویم رسمی ایران فرق دارد، اینجا تصحیح کنید.</p>
      <select value={h.offset} onChange={(e) => save(Number(e.target.value))} aria-label="تصحیح تاریخ قمری">
        {[-2, -1, 0, 1, 2].map((n) => <option key={n} value={n}>{n === 0 ? "بدون تصحیح" : `${faNum(Math.abs(n))} روز ${n < 0 ? "عقب‌تر" : "جلوتر"}`}</option>)}
      </select>
      {msg && <small role="status" className="muted"> {msg}</small>}
    </Section>
  );
}
