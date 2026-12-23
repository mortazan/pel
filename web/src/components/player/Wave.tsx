"use client";

import { KeyboardEvent, PointerEvent, useCallback, useEffect, useRef } from "react";
import { fmtDur } from "@/lib/format";
import { usePlayer } from "./context";

// ویژوالایزر قابل کشیدن به‌جای نوار پیشرفت. هنگام پخش، ارتفاع میله‌ها از طیف لحظه‌ای خود صدا (AnalyserNode)
// گرفته می‌شود: بم‌ها در وسط و زیرها به سمت دو لبه، پس با اوج و فرود صدا بالا و پایین می‌رود و در سکوت می‌خوابد.
// یک canvas کوچک، فقط وقتی دیده می‌شود با حداکثر ۳۰ فریم بر ثانیه؛ در مکث شکل ثابت اثر (ساخته‌شده از شناسه) نشان داده می‌شود.
// اگر مرورگر Web Audio را برای این پخش ندهد (مثل آیفون)، همان حرکت شبیه‌سازی‌شده قبلی می‌ماند.
function rng(seed: number) {
  let t = seed >>> 0 || 1;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
function shape(seed: number, n: number) {
  const r = rng(seed * 2654435761);
  const out = new Float32Array(n);
  const p1 = r() * 6.28, p2 = r() * 6.28, f1 = 1.5 + r() * 2, f2 = 5 + r() * 4;
  let sm = 0.5;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const env = 0.55 + 0.25 * Math.sin(x * 6.28 * f1 + p1) + 0.12 * Math.sin(x * 6.28 * f2 + p2);
    sm = sm * 0.55 + r() * 0.45;
    const edge = Math.min(1, x / 0.03, (1 - x) / 0.03);
    out[i] = Math.max(0.14, Math.min(1, env * (0.45 + 0.8 * sm) * Math.max(0.4, edge)));
  }
  return out;
}

const BW = 3, GAP = 2;

export default function Wave() {
  const p = usePlayer();
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  const last = useRef(0);
  const cache = useRef<{ key: string; arr: Float32Array } | null>(null);
  const pr = useRef(p); pr.current = p;
  const live = useRef<{ buf: Uint8Array<ArrayBuffer> | null; lv: Float32Array; mix: number; on: boolean }>({ buf: null, lv: new Float32Array(0), mix: 0, on: false });
  const colors = useRef({ on: "#e8b65c", buf: "#5d5a52", off: "#2a2f38" });
  const s = useRef({
    t: 0, wall: 0, d: 0, buf: 0, playing: false, rate: 1, a: null as number | null, b: null as number | null,
    hover: -1, drag: -1, vis: true, w: 0, h: 0, dpr: 1, id: 0, reduce: false,
  });

  const draw = useCallback((now: number) => {
    const c = cv.current, st = s.current;
    if (!c || !st.w || !st.h) return;
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    g.clearRect(0, 0, st.w, st.h);
    const n = Math.max(30, Math.min(160, Math.floor((st.w + GAP) / (BW + GAP))));
    const step = st.w / n;
    const key = `${st.id}:${n}`;
    if (cache.current?.key !== key) cache.current = { key, arr: shape(st.id, n) };
    const base = cache.current.arr;
    const t = st.drag >= 0 ? st.drag * st.d : Math.min(st.d || Infinity, st.t + (st.playing ? ((now - st.wall) / 1000) * st.rate : 0));
    const pos = st.d ? (t / st.d) * n : 0;
    const bufN = st.d ? (st.buf / st.d) * n : 0;
    const mid = st.h / 2, col = colors.current;
    if (st.a !== null && st.d) {
      const x1 = (st.a / st.d) * st.w, x2 = st.b !== null ? (st.b / st.d) * st.w : x1 + 2;
      g.fillStyle = "rgba(242,184,75,.2)"; g.fillRect(x1, 0, Math.max(2, x2 - x1), st.h);
    }
    let cur = "";
    const animate = st.playing && !st.reduce;
    // طیف لحظه‌ای: نیمه میله‌ها، باندهای لگاریتمی ۵۰ تا ۹۰۰۰ هرتز؛ قرینه نسبت به وسط
    const L = live.current, an = animate ? pr.current.analyser() : null;
    const half = Math.ceil(n / 2);
    if (L.lv.length !== half) L.lv = new Float32Array(half);
    if (an) {
      if (!L.buf || L.buf.length !== an.frequencyBinCount) L.buf = new Uint8Array(an.frequencyBinCount);
      an.getByteFrequencyData(L.buf);
      const hz = an.context.sampleRate / an.fftSize, top = L.buf.length - 1;
      for (let k = 0; k < half; k++) {
        const f0 = 50 * Math.pow(180, k / half), f1 = 50 * Math.pow(180, (k + 1) / half);
        const b0 = Math.min(top, Math.floor(f0 / hz)), b1 = Math.min(top, Math.max(b0, Math.ceil(f1 / hz) - 1));
        let m = 0; for (let b = b0; b <= b1; b++) if (L.buf[b] > m) m = L.buf[b];
        const v = Math.min(1, (m / 255) * (1 + 0.5 * (k / half)));
        L.lv[k] = v > L.lv[k] ? L.lv[k] + (v - L.lv[k]) * 0.7 : L.lv[k] * 0.8 + v * 0.2;
      }
      L.mix += (1 - L.mix) * 0.3; L.on = true;
    } else {
      L.mix *= 0.75; if (L.mix < 0.02) { L.mix = 0; L.on = false; }
    }
    const mix = L.on ? L.mix : 0;
    for (let i = 0; i < n; i++) {
      let hh = base[i] * st.h * 0.92;
      if (mix > 0) {
        const k = Math.min(half - 1, Math.floor(Math.abs(i + 0.5 - n / 2)));
        const lh = st.h * (0.1 + 0.9 * L.lv[k]) * (0.72 + 0.28 * base[i]);
        hh = hh * (1 - mix) + lh * mix;
      } else if (animate) {
        const dist = Math.abs(i + 0.5 - pos);
        if (dist < 10) hh *= 1 + 0.5 * (1 - dist / 10) * (0.5 + 0.5 * Math.sin(now / 110 + i * 0.9));
      }
      hh = Math.max(3, Math.min(st.h, hh));
      const f = i + 1 <= pos ? col.on : i < bufN ? col.buf : col.off;
      if (f !== cur) { g.fillStyle = f; cur = f; }
      g.fillRect(i * step + (step - BW) / 2, mid - hh / 2, BW, hh);
    }
    if (st.d) { g.fillStyle = "#fff"; g.fillRect(Math.min(st.w - 2, (pos / n) * st.w), 0, 2, st.h); }
    if (st.hover >= 0 && st.drag < 0) { g.fillStyle = "rgba(255,255,255,.45)"; g.fillRect(st.hover * st.w, 0, 1, st.h); }
  }, []);

  const running = () => { const st = s.current; return (st.playing || live.current.on) && st.vis && !st.reduce && !document.hidden; };
  const frame = useCallback((now: number) => {
    raf.current = 0;
    if (!running()) { draw(now); return; }
    if (now - last.current >= 33) { last.current = now; draw(now); }
    raf.current = requestAnimationFrame(frame);
  }, [draw]);
  const schedule = useCallback(() => {
    if (running()) { if (!raf.current) raf.current = requestAnimationFrame(frame); }
    else { if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; } draw(performance.now()); }
  }, [draw, frame]);

  // هر رندر: وضعیت جدید پلیر را می‌گیرد (بدون رندر دوباره canvas مگر لازم باشد)
  useEffect(() => {
    const st = s.current;
    st.t = p.time; st.wall = performance.now(); st.d = p.duration; st.buf = p.buffered; st.playing = p.playing; st.rate = p.rate;
    st.a = p.loop.a; st.b = p.loop.b; st.id = p.current?.id ?? 0;
    schedule();
  });

  useEffect(() => {
    const el = wrap.current, c = cv.current;
    if (!el || !c) return;
    const st = s.current;
    // رنگ‌ها از خود عنصر خوانده می‌شوند تا متغیرهای محلی نوار پخش (مثلاً در تم روشن) هم اعمال شوند؛
    // با تغییر تم دوباره خوانده و همان لحظه کشیده می‌شوند تا موج دیرتر از بقیه صفحه عوض نشود.
    const readColors = () => {
      const cs = getComputedStyle(el);
      colors.current.on = cs.getPropertyValue("--wave-on").trim() || cs.getPropertyValue("--ac").trim() || colors.current.on;
      colors.current.buf = cs.getPropertyValue("--wave-buf").trim() || colors.current.buf;
      colors.current.off = cs.getPropertyValue("--wave-off").trim() || colors.current.off;
    };
    readColors();
    const onTheme = () => { readColors(); draw(performance.now()); };
    window.addEventListener("p3-theme", onTheme);
    st.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fit = () => {
      const r = el.getBoundingClientRect();
      st.dpr = Math.min(2, window.devicePixelRatio || 1);
      st.w = r.width; st.h = r.height;
      c.width = Math.floor(r.width * st.dpr); c.height = Math.floor(r.height * st.dpr);
      schedule();
    };
    const ro = new ResizeObserver(fit); ro.observe(el);
    const io = new IntersectionObserver(([e]) => { st.vis = e.isIntersecting; schedule(); }); io.observe(el);
    const vis = () => schedule();
    document.addEventListener("visibilitychange", vis);
    fit();
    return () => { ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", vis); window.removeEventListener("p3-theme", onTheme); if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0; };
  }, [schedule, draw]);

  const ratio = (e: PointerEvent) => { const r = wrap.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  const down = (e: PointerEvent) => { if (!p.duration) return; wrap.current?.setPointerCapture(e.pointerId); s.current.drag = ratio(e); schedule(); };
  const move = (e: PointerEvent) => { const st = s.current; st.hover = ratio(e); if (st.drag >= 0) st.drag = st.hover; if (!running()) draw(performance.now()); };
  const up = (e: PointerEvent) => { const st = s.current; if (st.drag >= 0) { p.seek(ratio(e) * st.d); st.t = ratio(e) * st.d; st.wall = performance.now(); st.drag = -1; schedule(); } };
  const leave = () => { s.current.hover = -1; if (!running()) draw(performance.now()); };
  const key = (e: KeyboardEvent) => {
    const k = e.key;
    if (k === "ArrowLeft") p.skip(-5); else if (k === "ArrowRight") p.skip(5);
    else if (k === "Home") p.seek(0); else if (k === "End" && p.duration) p.seek(p.duration - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={wrap} className="wave" role="slider" tabIndex={0} aria-label="موقعیت پخش" aria-valuemin={0} aria-valuemax={Math.floor(p.duration || 0)}
      aria-valuenow={Math.floor(p.time)} aria-valuetext={`${fmtDur(p.time)} از ${fmtDur(p.duration)}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={leave} onPointerLeave={leave} onKeyDown={key}
    >
      <canvas ref={cv} aria-hidden />
    </div>
  );
}
