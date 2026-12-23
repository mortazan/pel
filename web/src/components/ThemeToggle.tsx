"use client";

// کلید تغییر تم روشن/تاریک؛ انتخاب کاربر در مرورگر ذخیره می‌شود و پیش از نقاشی صفحه (اسکریپت layout) اعمال می‌شود.
import { useEffect, useState } from "react";

export const THEME_KEY = "p3-theme";
type Mode = "dark" | "light";

export function applyTheme(m: Mode) {
  const el = document.documentElement;
  const set = () => {
    el.dataset.theme = m;
    el.style.colorScheme = m;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", m === "light" ? "#f6f3ec" : "#07090d");
    // اجزایی که رنگ را با اسکریپت می‌کشند (مثل موج پخش) همین لحظه به‌روز شوند
    window.dispatchEvent(new CustomEvent("p3-theme", { detail: m }));
  };
  // همه انتقال‌های CSS لحظه تغییر خاموش می‌شوند تا هر جزء با سرعت خودش (و با تأخیر) رنگ عوض نکند.
  // اگر مرورگر View Transitions را بدهد، کل صفحه یک‌جا و نرم (روی GPU) از تم قبلی به تم جدید محو می‌شود.
  el.classList.add("theme-switch");
  const done = () => { requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("theme-switch"))); };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const vt = (document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }).startViewTransition;
  if (vt && !reduce) {
    el.classList.add("theme-vt");
    const t = vt.call(document, set);
    t.finished.finally(() => { el.classList.remove("theme-vt"); done(); });
  } else {
    set();
    void el.offsetWidth;
    done();
  }
}

export default function ThemeToggle() {
  const [m, setM] = useState<Mode>("dark");
  useEffect(() => {
    setM(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    const on = (e: Event) => setM((e as CustomEvent<Mode>).detail);
    window.addEventListener("p3-theme", on);
    return () => window.removeEventListener("p3-theme", on);
  }, []);
  const flip = () => {
    const n: Mode = m === "light" ? "dark" : "light";
    try { localStorage.setItem(THEME_KEY, n); } catch {}
    applyTheme(n); setM(n);
  };
  const light = m === "light";
  return (
    <button type="button" className={`ib theme-tg ${light ? "is-light" : ""}`} onClick={flip} aria-label={light ? "تم تاریک" : "تم روشن"} title={light ? "تغییر به تم تاریک" : "تغییر به تم روشن"}>
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden className="tg-sun"><circle cx="12" cy="12" r="4.2" fill="currentColor" /><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" /></svg>
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden className="tg-moon"><path fill="currentColor" d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1Z" /></svg>
    </button>
  );
}
