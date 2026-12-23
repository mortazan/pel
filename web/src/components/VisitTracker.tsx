"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { post } from "@/lib/client";

// ثبت سبک بازدید صفحه‌ها برای آمار مدیریت (بدون کوکی؛ شناسه تصادفی فقط برای شمارش بازدیدکننده یکتا)
export default function VisitTracker() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (!path || path.startsWith("/admin")) return;
    let vid = "";
    try {
      vid = localStorage.getItem("p3_vid") ?? "";
      if (!vid) { vid = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("p3_vid", vid); }
    } catch {}
    const ref = first.current ? document.referrer : "";
    first.current = false;
    const t = setTimeout(() => {
      post("/events/visit", { path, ref, vid, mobile: window.matchMedia("(max-width:760px)").matches }).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [path]);
  return null;
}
