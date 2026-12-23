"use client";

// دکمه «بازگشت به بالا» برای صفحه‌های بلند؛ حلقه دورش میزان پیمایش صفحه را نشان می‌دهد
import { useEffect, useRef, useState } from "react";

const R = 21, C = 2 * Math.PI * R;

export default function BackToTop() {
  const [show, setShow] = useState(false);
  const ring = useRef<SVGCircleElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = 0;
      const h = document.documentElement.scrollHeight - window.innerHeight;
      const y = window.scrollY;
      // فقط در صفحه‌های بلند و وقتی کاربر کمی پایین رفته است
      setShow(h > window.innerHeight * 0.5 && y > Math.min(600, window.innerHeight * 0.6));
      if (ring.current) ring.current.style.strokeDashoffset = String(C * (1 - (h > 0 ? Math.min(1, y / h) : 0)));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    tick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); if (raf) cancelAnimationFrame(raf); };
  }, []);
  const up = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };
  return (
    <button type="button" className={`totop ${show ? "on" : ""}`} onClick={up} aria-label="بازگشت به بالای صفحه" title="بازگشت به بالا" tabIndex={show ? 0 : -1} aria-hidden={!show}>
      <svg viewBox="0 0 48 48" className="totop-ring" aria-hidden>
        <circle cx="24" cy="24" r={R} className="totop-bg" />
        <circle ref={ring} cx="24" cy="24" r={R} className="totop-fg" strokeDasharray={C} strokeDashoffset={C} />
      </svg>
      <svg viewBox="0 0 24 24" className="totop-ic" aria-hidden><path d="M12 19V6M6 11.5 12 5.5l6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );
}
