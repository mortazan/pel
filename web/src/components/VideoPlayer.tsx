"use client";

import { CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type Hls from "hls.js";
import { hlsSupported, loadHls, type HlsClass } from "@/lib/hls";
import Icon from "./Icon";
import { clientFetch, isAuthed, post } from "@/lib/client";
import { fmtDur } from "@/lib/format";
import { parseT } from "@/lib/time";
import { tryPlay } from "@/lib/autoplay";
import { hrefOf, useWatchQueue, wq } from "@/lib/watch-queue";
import { announce, onAnnounce } from "@/lib/media-bus";
import { loadPrefs, savePrefs } from "@/lib/prefs";
import type { Thumbs } from "@/lib/types";
import VolIcon from "./player/VolIcon";

type Props = { src: string; poster?: string; mediaId?: number; slug?: string; live?: boolean; nextHref?: string; nextTitle?: string; title?: string; thumbs?: Thumbs; autoPlay?: boolean; startAt?: number };
type Level = { i: number; h: number };
type Menu = "" | "main" | "speed" | "quality" | "sleep" | "cue";
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const fa = (n: number) => n.toLocaleString("fa-IR");
const SLEEP = [15, 30, 60];
const CUES = [1, 1.3, 1.6];

// کیفیت ذخیره‌شده را روی فهرست سطح‌های این ویدئو اعمال می‌کند (-1 یعنی خودکار)
function initialLevel(ls: Level[], p: { quality: number; audioOnly: boolean }): number {
  if (!ls.length) return -1;
  if (p.audioOnly) return ls[ls.length - 1].i;
  if (p.quality > 0) return (ls.find((l) => l.h <= p.quality) ?? ls[ls.length - 1]).i;
  return -1;
}

export default function VideoPlayer({ src, poster, mediaId, slug, live = false, nextHref, nextTitle, title, thumbs, autoPlay = false, startAt = 0 }: Props) {
  const router = useRouter();
  // صف تماشا: اگر چیزی در صف باشد، «بعدی» آن است؛ وگرنه ویدئوی پیشنهادی صفحه
  const queued = useWatchQueue()[0] ?? null;
  const hasNext = !!queued || !!nextHref;
  const nextName = queued ? queued.title : nextTitle;
  const hasNextRef = useRef(false);
  hasNextRef.current = hasNext;
  const goNext = useCallback(() => {
    const it = wq.take();
    if (it) { router.push(hrefOf(it)); return; }
    if (nextHref) router.push(nextHref + (nextHref.includes("?") ? "&" : "?") + "autoplay=1");
  }, [nextHref, router]);
  const wrap = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const attachSeq = useRef(0);
  const hover = useRef(false);
  const hideT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retries = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolumeS] = useState(1);
  const [muted, setMutedS] = useState(false);
  const [rate, setRateS] = useState(1);
  const [levels, setLevels] = useState<Level[]>([]);
  const [level, setLevel] = useState(-1);
  const [autoLevel, setAutoLevel] = useState(0);
  const [hasCaps, setHasCaps] = useState(false);
  const [caps, setCaps] = useState(false);
  const [fs, setFs] = useState(false);
  const [pip, setPip] = useState(false);
  const [show, setShow] = useState(true);
  const [menu, setMenu] = useState<Menu>("");
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [seekW, setSeekW] = useState(0);
  const [scrub, setScrub] = useState(false);
  const seekRef = useRef<HTMLDivElement>(null);
  const preloaded = useRef(false);
  const [atLive, setAtLive] = useState(true);
  const [autoNext, setAutoNext] = useState(true);
  // پس از بارگذاری بررسی می‌شود تا خروجی سرور و مرورگر یکسان بماند
  const [canPip, setCanPip] = useState(false);
  useEffect(() => { setCanPip(!!document.pictureInPictureEnabled); }, []);
  const resume = useRef(startAt); // هنگام جابه‌جایی بین نسخه‌ها از همان ثانیه ادامه می‌دهد
  const holder = useRef<HTMLDivElement>(null);
  const showRef = useRef(true);
  const wasShown = useRef(true);
  const ptr = useRef("mouse");
  const lastTime = useRef(0);
  const errorRef = useRef("");
  const [audioOnly, setAudioOnly] = useState(false);
  const [cue, setCue] = useState(1);
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const [sleepEnd, setSleepEndS] = useState(false);
  const sleepEndRef = useRef(false);
  const [sleepLeft, setSleepLeft] = useState(0);
  const [out, setOut] = useState(false);
  const [miniOff, setMiniOff] = useState(false);
  const [loopOn, setLoopOn] = useState(false);

  // هنگام پخش، صفحه خاموش نشود (در مرورگرهای پشتیبان)
  useEffect(() => {
    if (!playing) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release().catch(() => {}); };
  }, [playing]);

  const say = useCallback((text: string, action?: { label: string; run: () => void }, ms = 2200) => {
    setToast({ text, action });
    if (toastT.current) clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToast(null), ms);
  }, []);

  // ---------- بارگذاری منبع ----------
  const attach = useCallback(async () => {
    const v = vid.current;
    if (!v) return;
    const seq = ++attachSeq.current;
    hls.current?.destroy();
    hls.current = null;
    setError(""); setLevels([]); setLevel(-1); retries.current = 0;
    if (hlsSupported()) {
      let Hls: HlsClass;
      try { Hls = await loadHls(); } catch { if (seq === attachSeq.current) setError("پخش‌کننده بارگیری نشد؛ اتصال را بررسی کنید."); return; }
      if (seq !== attachSeq.current) return; // در این فاصله منبع عوض شده یا صفحه بسته شده
      const wanted = !v.paused; // کاربر پیش از آماده شدن، دکمه پخش را زده است
      const h = new Hls(live ? { lowLatencyMode: true, liveSyncDurationCount: 3, capLevelToPlayerSize: true } : { capLevelToPlayerSize: true, maxBufferLength: 60 });
      h.on(Hls.Events.MANIFEST_PARSED, () => {
        const ls = h.levels.map((l, i) => ({ i, h: l.height })).sort((a, b) => b.h - a.h);
        setLevels(ls);
        if (!live) { const idx = initialLevel(ls, loadPrefs()); if (idx !== -1) { h.currentLevel = idx; setLevel(idx); } }
      });
      h.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => setAutoLevel(h.levels[d.level]?.height ?? 0));
      h.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && retries.current < 3) { retries.current++; setTimeout(() => h.startLoad(), 1000 * retries.current); return; }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && retries.current < 3) { retries.current++; h.recoverMediaError(); return; }
        setBuffering(false);
        setError(live ? "پخش زنده در حال حاضر در دسترس نیست." : "خطا در پخش ویدئو؛ اتصال را بررسی کنید.");
      });
      h.loadSource(src);
      h.attachMedia(v);
      hls.current = h;
      if (wanted) v.play().catch(() => {});
    } else if (v.canPlayType("application/vnd.apple.mpegurl")) {
      v.src = src;
    } else {
      setError("مرورگر شما از این فرمت پشتیبانی نمی‌کند.");
    }
  }, [src, live]);

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    const p = loadPrefs();
    v.volume = p.volume; v.muted = p.muted; v.playbackRate = live ? 1 : p.rate;
    setVolumeS(p.volume); setMutedS(p.muted); setRateS(live ? 1 : p.rate); setAutoNext(p.autoNext); setCaps(p.captions); setAudioOnly(p.audioOnly && !live); setCue(p.cueScale);
    attach();
    (async () => {
      if (mediaId && isAuthed() && !live) {
        const r = await clientFetch<{ position_sec: number }>(`/progress/${mediaId}`);
        if (r && r.position_sec > 10 && !startAt && !new URLSearchParams(location.search).get("t")) {
          resume.current = r.position_sec;
          if (v.readyState >= 1) v.currentTime = r.position_sec;
        }
      }
    })();
    return () => { attachSeq.current++; hls.current?.destroy(); hls.current = null; };
  }, [attach, mediaId, live]);

  // ---------- رویدادهای ویدئو ----------
  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    let sent = false;
    const on = {
      loadedmetadata: () => {
        setDuration(isFinite(v.duration) ? v.duration : 0);
        const tsec = live ? 0 : parseT(new URLSearchParams(location.search).get("t"));
        if (tsec > 0) {
          resume.current = 0; v.currentTime = tsec;
          say(`پخش از ${fmtDur(tsec)}`, { label: "از ابتدا", run: () => { v.currentTime = 0; } }, 5000);
        } else if (resume.current > 0) {
          const at = resume.current; resume.current = 0; v.currentTime = at;
          say(`از ${fmtDur(at)} ادامه می‌دهیم`, { label: "از ابتدا", run: () => { v.currentTime = 0; } }, 6000);
        }
        const t = v.textTracks[0];
        if (t) t.mode = loadPrefs().captions ? "showing" : "hidden";
        // پخش خودکار ویدئوی بعدی: ابتدا با صدا، در صورت ممنوعیت بی‌صدا، و در غیر این صورت دکمه پخش
        if (autoPlay || new URLSearchParams(location.search).get("autoplay") === "1") {
          tryPlay(v).then((r) => {
            if (r === "muted") { setMutedS(true); say("پخش بی‌صدا شروع شد.", { label: "صدا", run: () => { v.muted = false; setMutedS(false); } }, 8000); }
            else if (r === "blocked") say("مرورگر پخش خودکار را نپذیرفت؛ دکمه پخش را بزنید.", undefined, 6000);
          });
        }
      },
      durationchange: () => setDuration(isFinite(v.duration) ? v.duration : 0),
      timeupdate: () => {
        setTime(v.currentTime); lastTime.current = v.currentTime;
        if (live && hls.current?.liveSyncPosition) setAtLive(hls.current.liveSyncPosition - v.currentTime < 10);
      },
      progress: () => {
        let end = 0;
        for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5) end = Math.max(end, v.buffered.end(i));
        setBuffered(end);
      },
      play: () => { setPlaying(true); setStarted(true); setEnded(false); setCount(null); announce("video"); if (!sent && mediaId) { sent = true; post("/events/play", { media_id: mediaId }); } },
      pause: () => setPlaying(false),
      waiting: () => setBuffering(true),
      playing: () => { setBuffering(false); setError(""); retries.current = 0; },
      canplay: () => setBuffering(false),
      ended: () => {
        setEnded(true); setPlaying(false);
        if (sleepEndRef.current) { sleepEndRef.current = false; setSleepEndS(false); say("خاموشی خودکار: پخش پایان یافت.", undefined, 4000); }
        else if (hasNextRef.current && loadPrefs().autoNext) setCount(5);
      },
      enterpictureinpicture: () => setPip(true),
      leavepictureinpicture: () => setPip(false),
      error: () => { if (!hls.current) setError("خطا در پخش ویدئو."); },
    };
    Object.entries(on).forEach(([k, fn]) => v.addEventListener(k, fn));
    return () => Object.entries(on).forEach(([k, fn]) => v.removeEventListener(k, fn));
  }, [live, mediaId, say]);

  // توقف هنگام پخش صدا و ذخیره موقعیت
  useEffect(() => onAnnounce((k) => { if (k === "audio") vid.current?.pause(); }), []);
  useEffect(() => {
    if (!mediaId || live) return;
    const save = () => {
      const v = vid.current;
      if (v && isAuthed() && v.currentTime > 5 && !v.ended) clientFetch(`/progress/${mediaId}`, { method: "PUT", body: JSON.stringify({ position_sec: Math.floor(v.currentTime) }) });
    };
    const id = setInterval(() => { if (!vid.current?.paused) save(); }, 15000);
    const v = vid.current;
    v?.addEventListener("pause", save);
    const vis = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); v?.removeEventListener("pause", save); document.removeEventListener("visibilitychange", vis); };
  }, [mediaId, live]);

  // شمارش معکوس ویدئوی بعدی
  useEffect(() => {
    if (count === null) return;
    if (count <= 0) { goNext(); return; }
    const id = setTimeout(() => setCount((c) => (c === null ? c : c - 1)), 1000);
    return () => clearTimeout(id);
  }, [count, goNext]);

  // ---------- کنش‌ها ----------
  const toggle = useCallback(() => {
    const v = vid.current;
    if (!v) return;
    if (v.paused) { announce("video"); v.play().catch(() => {}); } else v.pause();
  }, []);

  const seek = useCallback((t: number) => {
    const v = vid.current;
    if (!v) return;
    const max = isFinite(v.duration) ? v.duration : t;
    v.currentTime = Math.min(Math.max(0, t), max);
  }, []);
  const skip = useCallback((d: number) => { const v = vid.current; if (v) { seek(v.currentTime + d); say(`${d > 0 ? "+" : "−"}${fa(Math.abs(d))} ثانیه`, undefined, 700); } }, [seek, say]);

  const setVolume = useCallback((x: number) => {
    const v = vid.current;
    const val = Math.min(1, Math.max(0, x));
    if (v) { v.volume = val; v.muted = val === 0; }
    setVolumeS(val); setMutedS(val === 0);
    savePrefs({ volume: val, muted: val === 0 });
  }, []);
  const toggleMute = useCallback(() => {
    const v = vid.current;
    if (!v) return;
    v.muted = !v.muted;
    if (!v.muted && v.volume === 0) { v.volume = 0.5; setVolumeS(0.5); }
    setMutedS(v.muted);
    savePrefs({ muted: v.muted });
  }, []);
  const setRate = useCallback((r: number) => { if (vid.current) vid.current.playbackRate = r; setRateS(r); savePrefs({ rate: r }); }, []);
  const setQuality = useCallback((l: number) => {
    setLevel(l);
    if (hls.current) hls.current.currentLevel = l;
    savePrefs({ quality: l === -1 ? -1 : (levels.find((x) => x.i === l)?.h ?? -1), audioOnly: false });
    setAudioOnly(false); setMenu("");
  }, [levels]);

  const toggleCaps = useCallback(() => {
    const t = vid.current?.textTracks[0];
    if (!t) return;
    const on = t.mode !== "showing";
    t.mode = on ? "showing" : "hidden";
    setCaps(on); savePrefs({ captions: on });
  }, []);

  const toggleFs = useCallback(() => {
    const w = wrap.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null;
    const v = vid.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!w || !v) return;
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    if (w.requestFullscreen) w.requestFullscreen().catch(() => {});
    else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
  }, []);
  useEffect(() => {
    const h = () => {
      const on = !!document.fullscreenElement;
      setFs(on);
      // روی گوشی، تمام‌صفحه افقی شود
      const so = (typeof screen !== "undefined" ? screen.orientation : undefined) as unknown as { lock?: (o: string) => Promise<void>; unlock?: () => void } | undefined;
      if (window.matchMedia("(pointer: coarse)").matches && so) {
        if (on) so.lock?.("landscape").catch(() => {}); else so.unlock?.();
      }
    };
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);

  const togglePip = useCallback(async () => {
    const v = vid.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch { say("حالت تصویر در تصویر در این مرورگر در دسترس نیست."); }
  }, [say]);

  const copyTimeLink = useCallback(async () => {
    const v = vid.current;
    if (!v) return;
    const sec = Math.floor(v.currentTime);
    const url = `${location.origin}${location.pathname}?t=${sec}`;
    try { await navigator.clipboard.writeText(url); say(`لینک از ${fmtDur(sec)} کپی شد`); } catch { say("کپی لینک ممکن نشد."); }
    setMenu("");
  }, [say]);

  const toggleAudioOnly = useCallback(() => {
    const on = !audioOnly;
    setAudioOnly(on); savePrefs({ audioOnly: on });
    const h = hls.current;
    if (h && levels.length) { const idx = initialLevel(levels, { ...loadPrefs(), audioOnly: on }); h.currentLevel = idx; setLevel(idx); }
    say(on ? "حالت فقط صدا روشن شد؛ پایین‌ترین کیفیت پخش می‌شود." : "حالت فقط صدا خاموش شد.");
    setMenu("");
  }, [audioOnly, levels, say]);

  const setSleep = useCallback((m: number | "end" | null) => {
    sleepEndRef.current = m === "end"; setSleepEndS(m === "end");
    setSleepAt(typeof m === "number" ? Date.now() + m * 60000 : null);
    if (m !== null) say(m === "end" ? "بعد از پایان این ویدئو متوقف می‌شود." : `پخش بعد از ${fa(m)} دقیقه متوقف می‌شود.`);
    setMenu("");
  }, [say]);

  const goLive = useCallback(() => { const h = hls.current; const v = vid.current; if (h?.liveSyncPosition && v) v.currentTime = h.liveSyncPosition; v?.play().catch(() => {}); }, []);

  // ---------- نمایش و پنهان شدن کنترل‌ها ----------
  const reveal = useCallback(() => {
    setShow(true);
    if (hideT.current) clearTimeout(hideT.current);
    hideT.current = setTimeout(() => { if (!vid.current?.paused) setShow(false); }, 3000);
  }, []);
  useEffect(() => { if (!playing) setShow(true); else reveal(); }, [playing, reveal]);

  // ---------- صفحه‌کلید ----------
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const w = wrap.current;
      if (!w || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!(hover.current || w.contains(document.activeElement))) return;
      const t = e.target as HTMLElement;
      const editable = t.isContentEditable || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !["range", "checkbox", "radio", "button"].includes((t as HTMLInputElement).type));
      if (editable) return;
      if (t.tagName === "INPUT" && (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")) return;
      if ((t.tagName === "BUTTON" || t.tagName === "SELECT") && (e.key === " " || e.key === "Enter")) return;
      const key = e.key.toLowerCase();
      const v = vid.current;
      if (!v) return;
      let handled = true;
      if (key === " " || key === "k") toggle();
      else if (key === "j") skip(-10);
      else if (key === "l") skip(10);
      else if (key === "arrowleft") skip(-5);
      else if (key === "arrowright") skip(5);
      else if (key === "arrowup") setVolume(v.volume + 0.05);
      else if (key === "arrowdown") setVolume(v.volume - 0.05);
      else if (key === "m") toggleMute();
      else if (key === "f") toggleFs();
      else if (key === "c" && hasCaps) toggleCaps();
      else if (key === "i") togglePip();
      else if ((key === "<" || key === ">") && !live) { const i = RATES.indexOf(rate); const n = RATES[Math.min(RATES.length - 1, Math.max(0, (i < 0 ? 2 : i) + (key === ">" ? 1 : -1)))]; setRate(n); say(`سرعت ${n === 1 ? "عادی" : fa(n) + "×"}`, undefined, 700); }
      else if (key === "t" && !live) copyTimeLink();
      else if (key === "n" && hasNextRef.current) goNext();
      else if (key === "home" && !live) seek(0);
      else if (key === "end" && !live && isFinite(v.duration)) seek(v.duration);
      else if (/^[0-9]$/.test(key) && !live && isFinite(v.duration)) seek((+key / 10) * v.duration);
      else if (key === "escape" && menu) setMenu("");
      else handled = false;
      if (handled) { e.preventDefault(); reveal(); }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [toggle, skip, setVolume, toggleMute, toggleFs, toggleCaps, togglePip, seek, reveal, hasCaps, goNext, live, menu, rate, setRate, say, copyTimeLink]);

  // ---------- کلیک و دوبار کلیک روی تصویر ----------
  const onVideoClick = () => {
    if (menu) { setMenu(""); return; }
    // لمس اول فقط کنترل‌ها را نشان می‌دهد و ویدئو را متوقف نمی‌کند
    if (ptr.current === "touch" && !wasShown.current && !mini) { reveal(); return; }
    if (clickT.current) clearTimeout(clickT.current);
    clickT.current = setTimeout(toggle, 220);
  };
  const onVideoDbl = (e: React.MouseEvent) => {
    if (clickT.current) clearTimeout(clickT.current);
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (live || (x >= 0.33 && x <= 0.67)) toggleFs();
    else skip(x < 0.33 ? -10 : 10);
  };

  errorRef.current = error;
  const showControls = show || !playing || !!menu;
  const mini = out && playing && !fs && !miniOff;
  useEffect(() => { showRef.current = showControls; }, [showControls]);
  useEffect(() => { if (!out) setMiniOff(false); }, [out]);

  // پخش‌کننده کوچک شناور وقتی کاربر هنگام پخش از ویدئو پایین می‌رود
  useEffect(() => {
    const el = holder.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOut(!e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // خاموشی خودکار
  useEffect(() => {
    if (sleepAt === null) { setSleepLeft(0); return; }
    const tick = () => {
      const left = Math.max(0, Math.round((sleepAt - Date.now()) / 1000));
      setSleepLeft(left);
      if (left <= 0) { vid.current?.pause(); setSleepAt(null); say("خاموشی خودکار: پخش متوقف شد.", undefined, 5000); }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sleepAt, say]);

  // کنترل از قفل صفحه و اعلان سیستم
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const v = vid.current;
    if (!v) return;
    const ms = navigator.mediaSession;
    const safe = (a: MediaSessionAction, fn: MediaSessionActionHandler | null) => { try { ms.setActionHandler(a, fn); } catch {} };
    const onPlay = () => {
      try { ms.metadata = new MediaMetadata({ title: title ?? "Plan3", artist: "Plan3", artwork: poster ? [{ src: poster }] : [] }); } catch {}
      safe("play", () => { v.play().catch(() => {}); });
      safe("pause", () => v.pause());
      if (!live) {
        safe("seekbackward", () => skip(-10));
        safe("seekforward", () => skip(10));
        safe("seekto", (d) => { if (typeof d.seekTime === "number") seek(d.seekTime); });
      }
      safe("nexttrack", hasNext ? goNext : null);
    };
    let last = -1;
    const onTime = () => {
      const sec = Math.floor(v.currentTime);
      if (sec === last || live || !isFinite(v.duration) || !v.duration) return;
      last = sec;
      try { ms.setPositionState({ duration: v.duration, position: Math.min(v.currentTime, v.duration), playbackRate: v.playbackRate }); } catch {}
    };
    v.addEventListener("play", onPlay);
    v.addEventListener("timeupdate", onTime);
    return () => { v.removeEventListener("play", onPlay); v.removeEventListener("timeupdate", onTime); };
  }, [title, poster, live, hasNext, goNext, skip, seek]);

  // قطع و وصل اینترنت: بعد از وصل شدن، از همان‌جا ادامه بده
  useEffect(() => {
    const off = () => say("اتصال اینترنت قطع شد؛ پس از وصل شدن ادامه می‌دهیم.", undefined, 4000);
    const on = () => {
      if (errorRef.current) { resume.current = live ? 0 : lastTime.current; attach().then(() => vid.current?.play()).catch(() => {}); }
      else say("اتصال برقرار شد.", undefined, 1500);
    };
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, [attach, live, say]);

  // پیش‌نمایش نوار زمان
  const preload = () => {
    if (preloaded.current || !thumbs) return;
    preloaded.current = true;
    thumbs.sheets.forEach((u) => { const im = new Image(); im.src = u; });
  };
  const thumbStyle = (t: number): CSSProperties => {
    if (!thumbs) return {};
    const idx = Math.max(0, Math.min(thumbs.count - 1, Math.floor(t / thumbs.interval)));
    const per = thumbs.cols * thumbs.rows;
    const sheet = Math.min(thumbs.sheets.length - 1, Math.floor(idx / per));
    const within = idx - sheet * per;
    return {
      width: thumbs.w, height: thumbs.h, backgroundImage: `url(${thumbs.sheets[sheet]})`,
      backgroundPosition: `-${(within % thumbs.cols) * thumbs.w}px -${Math.floor(within / thumbs.cols) * thumbs.h}px`,
    };
  };
  const pvTime = duration > 0 ? (hoverPct !== null ? hoverPct * duration : scrub ? time : null) : null;
  const pvX = hoverPct !== null ? hoverPct * seekW : duration ? (time / duration) * seekW : 0;
  const half = (thumbs?.w ?? 36) / 2 + 6;
  const pvLeft = seekW > half * 2 ? Math.min(Math.max(pvX, half), seekW - half) : pvX;

  const pct = duration ? (time / duration) * 100 : 0;
  const buf = duration ? Math.max(pct, (buffered / duration) * 100) : 0;
  const levelLabel = level === -1 ? `خودکار${autoLevel ? ` (${fa(autoLevel)}p)` : ""}` : `${fa(levels.find((l) => l.i === level)?.h ?? 0)}p`;

  const sleepLabel = sleepAt ? `${fa(Math.floor(sleepLeft / 60))}:${fa(sleepLeft % 60).padStart(2, "۰")}` : sleepEnd ? "پایان ویدئو" : "خاموش";

  return (
    <div ref={holder} className="vp-holder">
    <div
      ref={wrap} className={`vp ${fs ? "is-fs" : ""} ${showControls ? "show" : ""} ${mini ? "mini" : ""} ${audioOnly ? "vp-audio" : ""}`}
      style={audioOnly && poster ? { backgroundImage: `url(${poster})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
      onPointerDown={(e) => { ptr.current = e.pointerType; wasShown.current = showRef.current; }} tabIndex={0} aria-label={title ? `پخش‌کننده ویدئو: ${title}` : "پخش‌کننده ویدئو"}
      onMouseEnter={() => { hover.current = true; reveal(); }} onMouseMove={reveal} onMouseLeave={() => { hover.current = false; setHoverPct(null); if (playing) setShow(false); }}
      onTouchStart={() => { setShow(true); reveal(); }}
    >
      <video ref={vid} className="vp-video" style={{ "--cue": cue } as CSSProperties} poster={poster} playsInline preload="metadata" onClick={onVideoClick} onDoubleClick={onVideoDbl}>
        {slug && !live && <track kind="subtitles" srcLang="fa" label="متن" src={`/api/media/${slug}/lyrics/download?format=vtt&inline=1`} onLoad={() => setHasCaps(true)} onError={() => setHasCaps(false)} />}
      </video>

      {audioOnly && !error && <div className="vp-ao" role="status">حالت فقط صدا</div>}
      {mini && (
        <div className="vp-minictl">
          <button aria-label={playing ? "توقف" : "پخش"} onClick={toggle}><Icon name={playing ? "pause" : "play"} size={20} /></button>
          <button aria-label="بازگشت به ویدئو" onClick={() => holder.current?.scrollIntoView({ behavior: "smooth", block: "center" })}><Icon name="chevup" size={20} /></button>
          <button aria-label="بستن و توقف" onClick={() => { vid.current?.pause(); setMiniOff(true); }}><Icon name="close" size={20} /></button>
        </div>
      )}
      {!started && !error && !playing && (
        <button className="vp-big" aria-label="پخش" onClick={toggle}><Icon name="play" size={34} /></button>
      )}
      {buffering && playing && !error && <div className="vp-spin" aria-label="در حال بارگذاری" role="status" />}
      {toast && (
        <div className="vp-toast" role="status">{toast.text}{toast.action && <button onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.label}</button>}</div>
      )}
      {error && (
        <div className="vp-err" role="alert"><p>{error}</p><button className="btn pri" onClick={() => { attach().then(() => vid.current?.play()).catch(() => {}); }}>تلاش دوباره</button></div>
      )}
      {ended && (
        <div className="vp-end">
          <button className="btn" onClick={() => { seek(0); toggle(); }}>پخش دوباره</button>
          {hasNext && (
            <div className="vp-next">
              <b>{nextName ? `بعدی: ${nextName}` : "ویدئوی بعدی"}</b>
              {count !== null && <small>{fa(count)} ثانیه دیگر…</small>}
              <div className="row-btns">
                <button className="btn pri" onClick={goNext}>پخش بعدی</button>
                {count !== null && <button className="btn" onClick={() => setCount(null)}>لغو</button>}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="vp-ctl" onClick={(e) => e.stopPropagation()}>
        {!live && (
          <div className="vp-seek" dir="ltr"
            ref={seekRef} onMouseEnter={preload}
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setSeekW(r.width); setHoverPct(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); }}
            onMouseLeave={() => setHoverPct(null)}>
            <div className="vp-track"><i className="b" style={{ width: `${buf}%` }} /><i className="p" style={{ width: `${pct}%` }} /></div>
            <input type="range" min={0} max={duration || 0} step={0.1} value={Math.min(time, duration || 0)} aria-label="موقعیت پخش"
              aria-valuetext={`${fmtDur(time)} از ${fmtDur(duration)}`} onChange={(e) => seek(+e.target.value)} style={{ "--pct": `${pct}%` } as CSSProperties}
              onPointerDown={() => { preload(); setScrub(true); setSeekW(seekRef.current?.getBoundingClientRect().width ?? 0); }}
              onPointerUp={() => setScrub(false)} onPointerCancel={() => setScrub(false)} onBlur={() => setScrub(false)} />
            {pvTime !== null && (
              <div className="vp-pv" style={{ left: pvLeft }} aria-hidden>
                {thumbs && <div className="vp-th" style={thumbStyle(pvTime)} />}
                <span>{fmtDur(pvTime)}</span>
              </div>
            )}
          </div>
        )}
        <div className="vp-row" dir="ltr">
          <button aria-label={playing ? "توقف" : "پخش"} onClick={toggle}><Icon name={playing ? "pause" : "play"} size={22} /></button>
          {!live && <button aria-label="۱۰ ثانیه عقب" onClick={() => skip(-10)}><Icon name="rew" size={22} /></button>}
          {!live && <button aria-label="۱۰ ثانیه جلو" onClick={() => skip(10)}><Icon name="fwd" size={22} /></button>}
          {hasNext && <button aria-label="ویدئوی بعدی" onClick={goNext}><Icon name="next" size={22} /></button>}
          <div className="vp-vol">
            <button aria-label={muted ? "صدا را وصل کن" : "قطع صدا"} onClick={toggleMute}><VolIcon volume={volume} muted={muted} size={22} /></button>
            <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="میزان صدا" onChange={(e) => setVolume(+e.target.value)} />
          </div>
          {live ? (
            <button className={`vp-live ${atLive ? "on" : ""}`} onClick={goLive} aria-label="بازگشت به پخش زنده"><i />زنده</button>
          ) : (
            <span className="vp-time">{fmtDur(time)} / {duration ? fmtDur(duration) : "--:--"}</span>
          )}
          <span className="sp" />
          {hasCaps && <button className={caps ? "on" : ""} aria-pressed={caps} aria-label="زیرنویس متن" onClick={toggleCaps}><Icon name="cc" size={22} /></button>}
          <div className="vp-menuwrap">
            <button aria-label="تنظیمات" aria-expanded={!!menu} onClick={() => setMenu(menu ? "" : "main")}><Icon name="gear" size={22} /></button>
            {menu && (
              <div className="vp-menu" role="menu" dir="rtl">
                {menu === "main" && (
                  <>
                    {!live && <button role="menuitem" onClick={() => setMenu("speed")}><span>سرعت پخش</span><small>{rate === 1 ? "عادی" : `${rate.toLocaleString("fa-IR")}×`}</small></button>}
                    {levels.length > 0 && <button role="menuitem" onClick={() => setMenu("quality")}><span>کیفیت</span><small>{levelLabel}</small></button>}
                    {!live && <button role="menuitem" onClick={toggleAudioOnly}><span>حالت فقط صدا</span><small>{audioOnly ? "روشن" : "خاموش"}</small></button>}
                    {hasCaps && <button role="menuitem" onClick={() => setMenu("cue")}><span>اندازه زیرنویس</span><small>{fa(Math.round(cue * 100))}٪</small></button>}
                    <button role="menuitem" onClick={() => setMenu("sleep")}><span>خاموشی خودکار</span><small>{sleepLabel}</small></button>
                    {!live && <button role="menuitem" onClick={copyTimeLink}><span>کپی لینک از این لحظه</span></button>}
                    {hasNext && (
                      <button role="menuitem" onClick={() => { const n = !autoNext; setAutoNext(n); savePrefs({ autoNext: n }); }}>
                        <span>پخش خودکار بعدی</span><small>{autoNext ? "روشن" : "خاموش"}</small>
                      </button>
                    )}
                    <button role="menuitem" onClick={() => setMenu("")}><span>بستن</span></button>
                  </>
                )}
                {menu === "speed" && (
                  <>
                    <button role="menuitem" className="back" onClick={() => setMenu("main")}>‹ سرعت پخش</button>
                    {RATES.map((r) => <button key={r} role="menuitemradio" aria-checked={rate === r} onClick={() => { setRate(r); setMenu(""); }}><span>{r === 1 ? "عادی" : `${r.toLocaleString("fa-IR")}×`}</span>{rate === r && <Icon name="check" size={16} />}</button>)}
                  </>
                )}
                {menu === "sleep" && (
                  <>
                    <button role="menuitem" className="back" onClick={() => setMenu("main")}>‹ خاموشی خودکار</button>
                    {SLEEP.map((m) => <button key={m} role="menuitem" onClick={() => setSleep(m)}><span>{fa(m)} دقیقه</span></button>)}
                    <button role="menuitem" onClick={() => setSleep("end")}><span>پایان این ویدئو</span>{sleepEnd && <Icon name="check" size={16} />}</button>
                    <button role="menuitem" onClick={() => setSleep(null)}><span>خاموش</span>{!sleepAt && !sleepEnd && <Icon name="check" size={16} />}</button>
                  </>
                )}
                {menu === "cue" && (
                  <>
                    <button role="menuitem" className="back" onClick={() => setMenu("main")}>‹ اندازه زیرنویس</button>
                    {CUES.map((c) => <button key={c} role="menuitemradio" aria-checked={cue === c} onClick={() => { setCue(c); savePrefs({ cueScale: c }); setMenu(""); }}><span>{c === 1 ? "عادی" : c === 1.3 ? "بزرگ" : "بزرگ‌تر"}</span>{cue === c && <Icon name="check" size={16} />}</button>)}
                  </>
                )}
                {menu === "quality" && (
                  <>
                    <button role="menuitem" className="back" onClick={() => setMenu("main")}>‹ کیفیت</button>
                    <button role="menuitemradio" aria-checked={level === -1} onClick={() => setQuality(-1)}><span>خودکار</span>{level === -1 && <Icon name="check" size={16} />}</button>
                    {levels.map((l) => <button key={l.i} role="menuitemradio" aria-checked={level === l.i} onClick={() => setQuality(l.i)}><span>{l.h ? `${fa(l.h)}p` : `سطح ${fa(l.i + 1)}`}</span>{level === l.i && <Icon name="check" size={16} />}</button>)}
                  </>
                )}
              </div>
            )}
          </div>
          {canPip && (
            <button className={pip ? "on" : ""} aria-label="تصویر در تصویر" onClick={togglePip}><Icon name="pip" size={22} /></button>
          )}
          {!live && (
            <button className={loopOn ? "on" : ""} aria-pressed={loopOn} aria-label="تکرار این ویدئو" onClick={() => { const v = vid.current; if (!v) return; v.loop = !loopOn; setLoopOn(!loopOn); say(!loopOn ? "تکرار روشن شد" : "تکرار خاموش شد"); }}><Icon name="repeat1" size={22} /></button>
          )}
          <button aria-label={fs ? "خروج از تمام‌صفحه" : "تمام‌صفحه"} onClick={toggleFs}><Icon name={fs ? "fsx" : "fs"} size={22} /></button>
        </div>
      </div>
    </div>
    </div>
  );
}
