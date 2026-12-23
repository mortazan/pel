"use client";

import Link from "@/components/Link";
import { CSSProperties, TouchEvent, useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { usePlayer } from "./context";
import Transport from "./Transport";
import Wave from "./Wave";
import BarLyric, { useBarLyric } from "./BarLyric";
import { fmtDur } from "@/lib/format";
import { useCoverTint } from "@/lib/cover-tint";
import VolIcon from "./VolIcon";

const MIN_KEY = "p3-bar-min";
const RATES = [0.75, 1, 1.25, 1.5, 2];

// نشانگر کوچک «در حال پخش»: چهار میله که هنگام پخش بالا و پایین می‌روند
function Eq({ on }: { on: boolean }) {
  return <span className={`geq ${on ? "on" : ""}`} aria-hidden><i /><i /><i /><i /></span>;
}

// حرکت انگشت روی نوار: چپ/راست = اثر قبلی/بعدی، پایین = کوچک کردن (یا بستن در حالت فشرده)
function useSwipe(h: { left?: () => void; right?: () => void; down?: () => void }) {
  const st = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest(".wave, input, select")) { st.current = null; return; }
      const t = e.touches[0]; st.current = { x: t.clientX, y: t.clientY, t: Date.now() };
    },
    onTouchEnd: (e: TouchEvent) => {
      const s = st.current; st.current = null;
      if (!s || Date.now() - s.t > 600) return;
      const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx > 0 ? h.right : h.left)?.();
      else if (dy > 50 && dy > Math.abs(dx) * 1.5) h.down?.();
    },
  };
}

// نوار پخش «کارت شیشه‌ای»: شیشه نیمه‌شفاف هم‌رنگ کاور اثر، با مصرع همان لحظه در بالای کارت.
// هنگام اسکرول به پایین به قرص فشرده تبدیل می‌شود و با اسکرول به بالا، توقف پخش یا خطا برمی‌گردد.
export default function PlayerBar() {
  const p = usePlayer();
  const ly = useBarLyric();
  const tint = useCoverTint(p.current?.cover_url);
  const [away, setAway] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const last = useRef(0);
  const acc = useRef(0);
  const has = !!p.current && !p.expanded && !p.closed;

  useEffect(() => { try { setMinimized(localStorage.getItem(MIN_KEY) === "1"); } catch {} }, []);

  useEffect(() => {
    last.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY, d = y - last.current;
      last.current = y;
      if (y < 120) { acc.current = 0; setAway(false); return; }
      if ((d > 0) !== (acc.current > 0)) acc.current = 0;
      acc.current += d;
      if (acc.current > 90) setAway(true);
      else if (acc.current < -40) setAway(false);
    };
    const onMove = (e: PointerEvent) => { if (e.pointerType === "mouse" && window.innerHeight - e.clientY < 36) setAway(false); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("pointermove", onMove); };
  }, []);

  useEffect(() => { setAway(false); }, [p.current?.id, p.error]);
  useEffect(() => { if (!p.playing) setAway(false); }, [p.playing]);
  useEffect(() => { if (!rateOpen) return; const c = () => setRateOpen(false); window.addEventListener("pointerdown", c); return () => window.removeEventListener("pointerdown", c); }, [rateOpen]);

  const compact = has && (minimized || (away && p.playing && !p.error));
  const withLy = ly.has && !ly.hidden;

  useEffect(() => {
    document.body.dataset.bar = !has ? "none" : compact ? "mini" : "full";
    if (has && !compact && withLy) document.body.dataset.barLy = "1"; else delete document.body.dataset.barLy;
    return () => { delete document.body.dataset.bar; delete document.body.dataset.barLy; };
  }, [has, compact, withLy]);

  function setMin(v: boolean) { setMinimized(v); setAway(false); try { localStorage.setItem(MIN_KEY, v ? "1" : "0"); } catch {} }
  const swipeBar = useSwipe({ right: p.next, left: p.prev, down: () => setMin(true) });
  const swipePill = useSwipe({ right: p.next, left: p.prev, down: p.close });

  if (!has) return null;
  const c = p.current!;
  const cover = c.cover_url ? { backgroundImage: `url(${c.cover_url})` } : undefined;
  const style = { "--tint": tint } as CSSProperties;
  const pct = p.duration ? Math.min(100, (p.time / p.duration) * 100) : 0;

  if (compact) {
    const line = withLy && ly.cur ? ly.cur : c.title;
    return (
      <div className="gpill" style={{ ...style, "--pct": `${pct}%` } as CSSProperties} role="region" aria-label="پخش‌کننده کوچک" {...swipePill}>
        <button className="cv" aria-label="باز کردن نوار پخش" onClick={() => setMin(false)} style={cover} />
        <button className="t" onClick={() => setMin(false)} aria-label={`نمایش نوار پخش: ${c.title}`}>
          <b key={line}>{line}</b>
        </button>
        <Eq on={p.playing && !p.buffering} />
        <button className={`pp ${p.buffering && p.playing ? "busy" : ""}`} aria-label={p.playing ? "توقف" : "پخش"} onClick={p.toggle}>
          <Icon name={p.playing ? "pause" : "play"} size={18} />
        </button>
        <button className="x" aria-label="بستن پخش‌کننده" title="بستن" onClick={p.close} onPointerDown={(e) => e.stopPropagation()}><Icon name="close" size={15} /></button>
        <i className="gpill-pr" aria-hidden />
      </div>
    );
  }

  return (
    <div className={`gbar ${withLy ? "ly" : ""}`} style={style} role="region" aria-label="پخش‌کننده" {...swipeBar}>
      <BarLyric ly={ly} />
      <div className="np">
        <button className="cv" aria-label="باز کردن پخش‌کننده کامل" onClick={() => p.setExpanded(true)} style={cover} />
        <div className="np-t">
          <Link href={`/m/${c.slug}`}><b>{c.title}</b></Link>
          <small>{c.artist?.name}</small>
        </div>
        <Eq on={p.playing && !p.buffering} />
      </div>
      <div className="ctl">
        <Transport />
      </div>
      <div className="seek" dir="ltr">
        <span>{fmtDur(p.time)}</span>
        <Wave />
        <span>{p.duration ? fmtDur(p.duration) : "--:--"}</span>
      </div>
      <div className="rt" dir="ltr">
        <button aria-label="پخش‌کننده کامل" title="پخش‌کننده کامل" onClick={() => p.setExpanded(true)}><Icon name="fs" size={18} /></button>
        <input className="vol" type="range" min={0} max={1} step={0.05} value={p.muted ? 0 : p.volume} aria-label="میزان صدا"
          style={{ "--v": `${(p.muted ? 0 : p.volume) * 100}%` } as CSSProperties} onChange={(e) => p.setVolume(+e.target.value)} />
        <button aria-label={p.muted ? "صدا را وصل کن" : "قطع صدا"} title={`صدا: ${Math.round((p.muted ? 0 : p.volume) * 100).toLocaleString("fa-IR")}٪`} onClick={p.toggleMute}><VolIcon volume={p.volume} muted={p.muted} size={19} /></button>
        <button aria-label="صف پخش" title="صف پخش" onClick={() => { p.setExpanded(true); setTimeout(() => window.dispatchEvent(new Event("p3-np-queue")), 0); }}>
          <Icon name="queue" size={19} />{p.queue.length > 1 && <small>{p.queue.length.toLocaleString("fa-IR")}</small>}
        </button>
        {ly.has && (
          <button className={ly.hidden ? "" : "on"} aria-pressed={!ly.hidden} aria-label={ly.hidden ? "نمایش متن" : "پنهان کردن متن"} title={ly.hidden ? "نمایش متن" : "پنهان کردن متن"} onClick={() => ly.setHidden(!ly.hidden)}>
            <Icon name="text" size={18} />
          </button>
        )}
        <span className="rate" onPointerDown={(e) => e.stopPropagation()}>
          <button aria-label="سرعت پخش" aria-expanded={rateOpen} onClick={() => setRateOpen((v) => !v)}>×{p.rate.toLocaleString("fa-IR")}</button>
          {rateOpen && (
            <span className="rate-pop" role="menu">
              {RATES.map((r) => <button key={r} role="menuitemradio" aria-checked={p.rate === r} className={p.rate === r ? "on" : ""} onClick={() => { p.setRate(r); setRateOpen(false); }}>×{r.toLocaleString("fa-IR")}</button>)}
            </span>
          )}
        </span>
        <button aria-label="کوچک کردن نوار پخش" title="کوچک کردن" onClick={() => setMin(true)}><Icon name="chevdown" size={19} /></button>
      </div>
      {/* کلید بستن در گوشه چپ کارت؛ در موبایل هم دیده می‌شود */}
      <button className="gclose" aria-label="بستن پخش‌کننده" title="بستن پخش‌کننده" onClick={p.close} onPointerDown={(e) => e.stopPropagation()}>
        <Icon name="close" size={15} />
      </button>
      {p.error && <div className="perr" role="alert">{p.error}{p.skipIn !== null && ` رفتن به اثر بعدی تا ${p.skipIn.toLocaleString("fa-IR")} ثانیه…`} <button onClick={p.retry}>تلاش دوباره</button>{p.skipIn !== null && <button onClick={p.cancelSkip}>لغو</button>}</div>}
    </div>
  );
}
