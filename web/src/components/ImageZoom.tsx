"use client";

// کلیک روی تصویر پروفایل یا کاور: نمایش بزرگ‌تر با پس‌زمینه مات و بزرگ‌نمایی نرم؛ Esc یا کلیک بیرون می‌بندد.
// gallery اگر داده شود، با کلیدهای چپ و راست میان تصویرها جابه‌جا می‌شود.
import { ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

type Props = { src?: string; alt: string; children: ReactNode; className?: string; round?: boolean; gallery?: string[]; index?: number };

export default function ImageZoom({ src, alt, children, className = "", round = false, gallery, index = 0 }: Props) {
  const list = gallery?.length ? gallery : src ? [src] : [];
  const [open, setOpen] = useState(-1);
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => { setClosing(true); setTimeout(() => { setOpen(-1); setClosing(false); }, 220); }, []);
  useEffect(() => {
    if (open < 0) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (list.length > 1 && e.key === "ArrowLeft") setOpen((i) => (i + 1) % list.length);
      if (list.length > 1 && e.key === "ArrowRight") setOpen((i) => (i - 1 + list.length) % list.length);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [open, close, list.length]);
  if (!list.length) return <>{children}</>;
  const cur = list[Math.max(0, open)];
  return (
    <>
      <button type="button" className={`iz-btn ${round ? "round" : ""} ${className}`} onClick={() => setOpen(Math.min(index, list.length - 1))} aria-label={`نمایش بزرگ ${alt}`}>
        {children}
        <span className="iz-hint" aria-hidden><svg viewBox="0 0 24 24" width="16" height="16"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM20 20l-4.6-4.6M10.5 7.5v6M7.5 10.5h6" /></svg></span>
      </button>
      {open >= 0 && createPortal(
        <div className={`iz-ov ${closing ? "out" : ""}`} role="dialog" aria-modal="true" aria-label={alt} onClick={close}>
          <div className="iz-glow" style={{ backgroundImage: `url(${cur})` }} aria-hidden />
          <figure className={`iz-fig ${round && list.length === 1 ? "round" : ""}`} onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={cur} src={cur} alt={alt} />
            <figcaption>{alt}{list.length > 1 && <span> · {(open + 1).toLocaleString("fa-IR")} از {list.length.toLocaleString("fa-IR")}</span>}</figcaption>
          </figure>
          <button type="button" className="iz-x" onClick={close} aria-label="بستن">
            <svg viewBox="0 0 24 24" width="20" height="20"><path stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
          {list.length > 1 && <>
            <button type="button" className="iz-nav nx" onClick={(e) => { e.stopPropagation(); setOpen((i) => (i + 1) % list.length); }} aria-label="بعدی">‹</button>
            <button type="button" className="iz-nav pv" onClick={(e) => { e.stopPropagation(); setOpen((i) => (i - 1 + list.length) % list.length); }} aria-label="قبلی">›</button>
          </>}
        </div>, document.body)}
    </>
  );
}
