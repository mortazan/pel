"use client";

import { ReactNode, useEffect, useRef } from "react";
import Icon from "./Icon";

// کاروسل افقی بدون دکمه: در لمسی اسکرول بومی و در دسکتاپ کشیدن با ماوس همراه با حرکت لختی نرم
// و در پایان، چسبیدن ملایم به نزدیک‌ترین کارت. چرخ ماوس افقی (یا Shift+چرخ) و کلیدهای جهت‌دار هم کار می‌کنند.
export default function Carousel({ title, icon, actions, children, className = "" }: { title: string; icon?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let down = false, moved = false, sx = 0, sl = 0, lx = 0, lt = 0, v = 0, raf = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    // پس از رهاکردن: به نزدیک‌ترین ابتدای کارت می‌چسبد
    const snap = () => {
      const kids = Array.from(el.children) as HTMLElement[];
      if (!kids.length) return;
      const box = el.getBoundingClientRect();
      const rtl = getComputedStyle(el).direction === "rtl";
      const pad = parseFloat(getComputedStyle(el).paddingInlineStart) || 0;
      let best = 0, bd = Infinity;
      for (const k of kids) {
        const r = k.getBoundingClientRect();
        const d = rtl ? (box.right - pad) - r.right : r.left - (box.left + pad);
        if (Math.abs(d) < Math.abs(bd)) { bd = d; best = d; }
      }
      if (Math.abs(best) > 2) el.scrollBy({ left: rtl ? -best : best, behavior: reduce ? "auto" : "smooth" });
    };
    const glide = () => {
      v *= 0.94;
      el.scrollLeft -= v;
      if (Math.abs(v) > 0.35) raf = requestAnimationFrame(glide);
      else { raf = 0; el.classList.remove("drag"); snap(); }
    };
    const pd = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      stop(); down = true; moved = false; sx = lx = e.clientX; sl = el.scrollLeft; lt = performance.now(); v = 0;
    };
    const pm = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - sx;
      if (!moved && Math.abs(dx) > 5) { moved = true; el.classList.add("drag"); }
      if (!moved) return;
      el.scrollLeft = sl - dx;
      const t = performance.now(), dt = Math.max(1, t - lt);
      v = v * 0.4 + ((e.clientX - lx) / dt) * 16 * 0.6;
      lx = e.clientX; lt = t;
    };
    const end = () => {
      if (!down) return;
      down = false;
      if (!moved) return;
      if (reduce || Math.abs(v) < 1) { el.classList.remove("drag"); snap(); return; }
      raf = requestAnimationFrame(glide);
    };
    const click = (e: MouseEvent) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } };
    const noDrag = (e: Event) => e.preventDefault();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement;
      if (t.closest("input,textarea,select")) return;
      e.preventDefault();
      el.scrollBy({ left: (e.key === "ArrowLeft" ? -1 : 1) * el.clientWidth * 0.8, behavior: reduce ? "auto" : "smooth" });
    };
    el.addEventListener("pointerdown", pd);
    window.addEventListener("pointermove", pm);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    el.addEventListener("click", click, true);
    el.addEventListener("dragstart", noDrag);
    el.addEventListener("keydown", key);
    el.addEventListener("wheel", stop, { passive: true });
    return () => {
      stop();
      el.removeEventListener("pointerdown", pd);
      window.removeEventListener("pointermove", pm);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      el.removeEventListener("click", click, true);
      el.removeEventListener("dragstart", noDrag);
      el.removeEventListener("keydown", key);
      el.removeEventListener("wheel", stop);
    };
  }, []);

  return (
    <section className={`car-sec ${className}`}>
      <div className="sec">
        <h2 title={title}>{icon && <Icon name={icon} size={17} />}<span>{title}</span></h2>
        {actions && <span className="row-btns">{actions}</span>}
      </div>
      <div className="car" ref={ref} role="region" aria-label={title} tabIndex={0}>
        {children}
      </div>
    </section>
  );
}
