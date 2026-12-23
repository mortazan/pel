"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlayer } from "@/components/PlayerProvider";
import type { Card } from "@/lib/types";

type L = { text: string; t: number | null };
const RE = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/;
const fmt = (t: number) => { const m = Math.floor(t / 60); return `${String(m).padStart(2, "0")}:${(t - m * 60).toFixed(2).padStart(5, "0")}`; };
const parseT = (s: string): number | null => { const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(s.trim()); return m ? +m[1] * 60 + +m[2] : null; };

function parseLines(lrc: string, plain: string): L[] {
  const timed: L[] = [];
  for (const ln of lrc.split("\n")) { const m = RE.exec(ln.trim()); if (m) timed.push({ t: +m[1] * 60 + +m[2], text: m[3].trim() }); }
  const rows = plain.split("\n").map((s) => s.trim()).filter(Boolean);
  if (!rows.length) return timed;
  if (!timed.length) return rows.map((text) => ({ text, t: null }));
  // هر مصرع با زمان هم‌متن خودش جفت می‌شود (حتی اگر زمان‌ها به ترتیب مصرع‌ها ثبت نشده باشند)
  const used = new Set<number>();
  const out: L[] = rows.map((text) => {
    const j = timed.findIndex((x, k) => !used.has(k) && x.text === text);
    if (j < 0) return { text, t: null };
    used.add(j);
    return { text, t: timed[j].t };
  });
  // هم‌تعداد: مصرع‌هایی که متنشان ویرایش شده، زمان‌های جفت‌نشده را به ترتیب می‌گیرند
  if (rows.length === timed.length) {
    const rest = timed.filter((_, k) => !used.has(k));
    let r = 0;
    for (const l of out) if (l.t === null && r < rest.length) l.t = rest[r++].t;
  }
  return out;
}

const toLrc = (ls: L[]) => ls.filter((l) => l.t !== null).sort((a, b) => a.t! - b.t!).map((l) => `[${fmt(l.t!)}] ${l.text}`).join("\n");

// ثبت زمان مصرع‌ها هنگام شنیدن: با هر بار فشردن Space، زمان همان لحظه برای مصرع بعدی ثبت می‌شود.
export default function LyricSync({ card, plain, lrc, onApply }: { card: Card; plain: string; lrc: string; onApply: (lrc: string, plain: string) => void }) {
  const p = usePlayer();
  const [lines, setLines] = useState<L[]>([]);
  const [armed, setArmed] = useState(false);
  const [lag, setLag] = useState(0.2);
  // هر تغییر در فهرست، بی‌درنگ به متن LRC (و در صورت ویرایش متن، به متن ساده) منتقل می‌شود تا «ذخیره متن» همیشه آخرین زمان‌ها را بفرستد.
  const touched = useRef<"" | "t" | "x">("");
  const sent = useRef<string | null>(null);
  const setDirty = (_: boolean, text = false) => { if (text) touched.current = "x"; else if (!touched.current) touched.current = "t"; };

  useEffect(() => {
    if (sent.current === lrc + "\u0000" + plain) return;
    setLines(parseLines(lrc, plain));
  }, [lrc, plain]);

  useEffect(() => {
    const how = touched.current;
    if (!how) return;
    touched.current = "";
    const nl = toLrc(lines);
    const np = how === "x" || !plain.trim() ? lines.map((l) => l.text).join("\n") : plain;
    sent.current = nl + "\u0000" + np;
    if (nl !== lrc || np !== plain) onApply(nl, np);
  }, [lines]); // eslint-disable-line react-hooks/exhaustive-deps

  const cursor = useMemo(() => { const i = lines.findIndex((l) => l.t === null); return i < 0 ? lines.length : i; }, [lines]);
  const active = useMemo(() => (p.current?.id === card.id ? lines.reduce((a, l, i) => (l.t !== null && l.t <= p.time ? i : a), -1) : -1), [lines, p.time, p.current?.id, card.id]);
  const patch = (i: number, v: Partial<L>) => { setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...v } : l))); setDirty(true, "text" in v); };

  const stamp = useCallback(() => {
    const t = Math.max(0, +(p.now() - lag).toFixed(2));
    setLines((ls) => { const i = ls.findIndex((l) => l.t === null); if (i < 0) return ls; const n = [...ls]; n[i] = { ...n[i], t }; return n; });
    setDirty(true);
  }, [p, lag]);
  const undo = useCallback(() => {
    setLines((ls) => { let i = ls.length - 1; while (i >= 0 && ls[i].t === null) i--; if (i < 0) return ls; const n = [...ls]; n[i] = { ...n[i], t: null }; return n; });
    setDirty(true);
  }, []);

  // در حالت ثبت، کلیدها قبل از میان‌برهای عمومی پلیر گرفته می‌شوند تا Space پخش را متوقف نکند
  useEffect(() => {
    if (!armed) return;
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); stamp(); }
      else if (e.key === "Backspace") { e.preventDefault(); e.stopImmediatePropagation(); undo(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); p.skip(-3); }
      else if (e.key === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); p.skip(3); }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [armed, stamp, undo, p]);

  const playPause = () => (p.current?.id === card.id ? p.toggle() : p.play(card, [card]));
  const shift = (d: number) => { setLines((ls) => ls.map((l) => (l.t === null ? l : { ...l, t: Math.max(0, +(l.t + d).toFixed(2)) }))); setDirty(true); };
  const done = lines.filter((l) => l.t !== null).length;
  if (!lines.length) return <p className="muted">ابتدا متن ساده را بنویسید (هر مصرع یک خط) تا ثبت زمان‌ها فعال شود.</p>;

  return (
    <div className="ls">
      <div className="ls-bar">
        <button className="btn" onClick={playPause}>{p.current?.id === card.id && p.playing ? "توقف" : "پخش"}</button>
        <button className={`btn ${armed ? "pri" : ""}`} aria-pressed={armed} onClick={() => setArmed(!armed)}>{armed ? "حالت ثبت روشن است" : "روشن‌کردن حالت ثبت"}</button>
        <button className="btn pri ls-stamp" disabled={cursor >= lines.length} onClick={stamp}>ثبت زمان مصرع بعدی (Space)</button>
        <button className="btn" onClick={undo}>برگشت (Backspace)</button>
        <label className="ls-lag">جبران تأخیر واکنش <input type="number" min={0} max={1} step={0.05} value={lag} onChange={(e) => setLag(Math.max(0, Math.min(1, +e.target.value || 0)))} /> ثانیه</label>
      </div>
      <p className="muted">{done.toLocaleString("fa-IR")} از {lines.length.toLocaleString("fa-IR")} مصرع زمان‌دار شد. ← و → در حالت ثبت، ۳ ثانیه جابه‌جا می‌کنند. زمان‌ها خودکار در «متن زمان‌بندی‌شده» نوشته و چند لحظه بعد خودکار ذخیره می‌شوند.</p>
      <ol className="ls-list">
        {lines.map((l, i) => (
          <li key={i} className={`${i === active ? "on" : ""} ${i === cursor ? "next" : ""}`}>
            <input className="ls-t" dir="ltr" aria-label={`زمان مصرع ${i + 1}`} value={l.t === null ? "" : fmt(l.t)} placeholder="--:--.--"
              onChange={(e) => { const v = e.target.value.trim(); if (!v) patch(i, { t: null }); else { const t = parseT(v); if (t !== null) patch(i, { t }); } }} />
            <span className="ls-n">
              <button aria-label="۰٫۱ ثانیه عقب‌تر" disabled={l.t === null} onClick={() => patch(i, { t: Math.max(0, +(l.t! - 0.1).toFixed(2)) })}>−</button>
              <button aria-label="۰٫۱ ثانیه جلوتر" disabled={l.t === null} onClick={() => patch(i, { t: +(l.t! + 0.1).toFixed(2) })}>+</button>
            </span>
            <input className="ls-x" value={l.text} aria-label={`متن مصرع ${i + 1}`} onChange={(e) => patch(i, { text: e.target.value })} />
            <button aria-label="پخش از این مصرع" disabled={l.t === null} onClick={() => { const t = Math.max(0, l.t! - 1); if (p.current?.id !== card.id) { p.play(card, [card]); setTimeout(() => p.seek(t), 900); } else p.seek(t); }}>▶</button>
            <button aria-label="پاک‌کردن زمان" disabled={l.t === null} onClick={() => patch(i, { t: null })}>✕</button>
          </li>
        ))}
      </ol>
      <div className="ls-bar">
        <button className="btn" onClick={() => shift(-0.5)}>همه ۰٫۵ ثانیه عقب‌تر</button>
        <button className="btn" onClick={() => shift(0.5)}>همه ۰٫۵ ثانیه جلوتر</button>
        <button className="btn" onClick={() => { setLines((ls) => ls.map((l) => ({ ...l, t: null }))); setDirty(true); }}>پاک‌کردن همه زمان‌ها</button>
      </div>
    </div>
  );
}
