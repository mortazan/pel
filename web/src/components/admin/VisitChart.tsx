"use client";

import { useMemo, useState } from "react";

export type Pt = { day: string; pageviews: number; visitors: number; plays: number };
const fa = (n: number) => Math.round(n).toLocaleString("fa-IR");
const faDay = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("fa-IR", { month: "short", day: "numeric" });

const SERIES: { k: keyof Omit<Pt, "day">; label: string; cls: string }[] = [
  { k: "pageviews", label: "بازدید صفحه", cls: "s1" },
  { k: "visitors", label: "بازدیدکننده یکتا", cls: "s2" },
  { k: "plays", label: "پخش", cls: "s3" },
];

// نمودار خطی سبک SVG؛ بدون کتابخانه و با راهنمای شناور روی هر روز
export default function VisitChart({ data, height = 240, compact = false }: { data: Pt[]; height?: number; compact?: boolean }) {
  const [hi, setHi] = useState(-1);
  const [off, setOff] = useState<Record<string, boolean>>({});
  const W = 800, H = height, P = { t: 14, r: 10, b: compact ? 8 : 26, l: compact ? 8 : 44 };
  const max = useMemo(() => {
    const m = Math.max(1, ...data.flatMap((d) => SERIES.filter((s) => !off[s.k]).map((s) => d[s.k])));
    const p = Math.pow(10, Math.floor(Math.log10(m)));
    return Math.ceil(m / p) * p;
  }, [data, off]);
  if (!data.length) return <p className="muted">داده‌ای برای نمایش نیست.</p>;
  const x = (i: number) => P.l + (data.length < 2 ? (W - P.l - P.r) / 2 : (i / (data.length - 1)) * (W - P.l - P.r));
  const y = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  const path = (k: keyof Omit<Pt, "day">) => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join("");
  const area = (k: keyof Omit<Pt, "day">) => `${path(k)}L${x(data.length - 1)},${H - P.b}L${x(0)},${H - P.b}Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const every = Math.max(1, Math.ceil(data.length / 8));
  const h = hi >= 0 ? data[hi] : null;
  return (
    <div className={`vc ${compact ? "compact" : ""}`}>
      {!compact && (
        <div className="vc-leg">
          {SERIES.map((s) => (
            <button key={s.k} type="button" className={`${s.cls} ${off[s.k] ? "off" : ""}`} onClick={() => setOff((o) => ({ ...o, [s.k]: !o[s.k] }))} aria-pressed={!off[s.k]}>
              <i />{s.label}
            </button>
          ))}
        </div>
      )}
      <div className="vc-box">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="نمودار بازدید روزانه"
          onMouseLeave={() => setHi(-1)}
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (data.length - 1));
            setHi(Math.max(0, Math.min(data.length - 1, i)));
          }}>
          <defs>
            {SERIES.map((s) => (
              <linearGradient key={s.k} id={`vc-${s.cls}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" className={`vc-stop ${s.cls}`} stopOpacity=".28" /><stop offset="1" className={`vc-stop ${s.cls}`} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {!compact && ticks.map((t) => <line key={t} x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="vc-grid" />)}
          {SERIES.filter((s) => !off[s.k]).map((s) => (
            <g key={s.k} className={s.cls}>
              <path d={area(s.k)} fill={`url(#vc-${s.cls})`} />
              <path d={path(s.k)} className="vc-line" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
          {hi >= 0 && <line x1={x(hi)} x2={x(hi)} y1={P.t} y2={H - P.b} className="vc-cur" vectorEffect="non-scaling-stroke" />}
        </svg>
        {!compact && (
          <div className="vc-y" aria-hidden>{ticks.map((t) => <span key={t} style={{ top: `${(y(t) / H) * 100}%` }}>{fa(t)}</span>)}</div>
        )}
        {!compact && (
          <div className="vc-x" aria-hidden>
            {data.map((d, i) => (i % every === 0 || i === data.length - 1) && <span key={d.day} style={{ left: `${(x(i) / W) * 100}%` }}>{faDay(d.day)}</span>)}
          </div>
        )}
        {h && (
          <div className="vc-tip" style={{ left: `${(x(hi) / W) * 100}%` }}>
            <b>{faDay(h.day)}</b>
            {SERIES.filter((s) => !off[s.k]).map((s) => <span key={s.k} className={s.cls}><i />{s.label}: {fa(h[s.k])}</span>)}
          </div>
        )}
      </div>
    </div>
  );
}
