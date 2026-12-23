"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type Hls from "hls.js";
import { hlsSupported, loadHls, type HlsClass } from "@/lib/hls";
import { clientFetch, isAuthed, post } from "@/lib/client";
import { Card } from "@/lib/types";
import { loadPrefs, savePrefs } from "@/lib/prefs";
import { announce, onAnnounce } from "@/lib/media-bus";
import { AudioFx, PRESETS, clampGain } from "@/lib/audio-fx";
import { Ctx, PlayerCtx, Repeat, Sleep } from "./player/context";
import PlayerBar from "./player/PlayerBar";
import NowPlaying from "./player/NowPlaying";

export { usePlayer } from "./player/context";

const QUEUE_KEY = "p3_queue";
const dedupe = (l: Card[]) => { const s = new Set<number>(); return l.filter((c) => (s.has(c.id) ? false : (s.add(c.id), true))); };

export default function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const hls = useRef<Hls | null>(null);
  const HlsLib = useRef<HlsClass | null>(null);

  const [current, setCurrent] = useState<Card | null>(null);
  const [queue, setQueue] = useState<Card[]>([]);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState("");
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [rate, setRateState] = useState(1);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [repeat, setRepeatState] = useState<Repeat>("off");
  const [shuffle, setShuffle] = useState(false);
  const [loop, setLoop] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [sleep, setSleepState] = useState<Sleep>(null);
  const [expanded, setExpanded] = useState(false);
  const [closed, setClosed] = useState(false);
  const [upNext, setUpNext] = useState<Card | null>(null);
  const [skipIn, setSkipIn] = useState<number | null>(null);
  const [eq, setEq] = useState({ on: false, preset: "flat", gains: PRESETS.flat.gains.slice() });
  const [leveling, setLevelingS] = useState(false);
  const [xf, setXfS] = useState(0);
  const [fxMsg, setFxMsg] = useState("");
  const [fxOk, setFxOk] = useState(false);
  const [xfOk, setXfOk] = useState(false);
  const [fxVer, setFxVer] = useState(0);

  // آخرین مقادیر برای استفاده در رویدادها بدون بسته‌شدن روی مقدار قدیمی
  const S = useRef({ current, queue, repeat, shuffle, loop, rate, volume, muted, sleep, eq, leveling, xf: 0 });
  S.current = { current, queue, repeat, shuffle, loop, rate, volume, muted, sleep, eq, leveling, xf: xfOk ? xf : 0 };

  const loadSeq = useRef(0);
  const loadedId = useRef<number | null>(null);
  const resumeAt = useRef(0);
  const restoredAt = useRef(0);
  const retries = useRef(0);
  const history = useRef<number[]>([]);
  const prefsLoaded = useRef(false);
  const planned = useRef<Card | null>(null);
  const elA = useRef<HTMLAudioElement | null>(null);
  const elB = useRef<HTMLAudioElement | null>(null);
  const fxRef = useRef<AudioFx | null>(null);
  const prepared = useRef<{ id: number; hls: Hls | null; failed: boolean } | null>(null);
  const prepSeq = useRef(0);
  const xfRun = useRef<{ old: HTMLAudioElement; oldHls: Hls | null; timer: ReturnType<typeof setInterval> } | null>(null);
  const fn = useRef<{ goTo: (c: Card) => void; pickNext: () => Card | null; prepare: () => void; startCrossfade: () => void; fxEnsure: () => boolean }>({ goTo: () => {}, pickNext: () => null, prepare: () => {}, startCrossfade: () => {}, fxEnsure: () => false });
  const prefetched = useRef<number | null>(null);
  const skips = useRef(0);
  const streamCache = useRef(new Map<string, { url: string; t: number }>());

  // نشانی پخش را ۵ دقیقه نگه می‌دارد تا پخش بعدی و تلاش دوباره سریع‌تر شود
  const getStream = useCallback(async (slug: string): Promise<string | undefined> => {
    const hit = streamCache.current.get(slug);
    if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.url;
    const d = await clientFetch<{ stream_url?: string }>(`/media/${slug}`);
    if (!d?.stream_url) return undefined;
    if (streamCache.current.size > 24) streamCache.current.delete(streamCache.current.keys().next().value as string);
    streamCache.current.set(slug, { url: d.stream_url, t: Date.now() });
    return d.stream_url;
  }, []);

  const applyVolume = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    el.volume = S.current.volume;
    el.muted = S.current.muted;
  }, []);

  // ---------- موتور صدا: اکولایزر و محو بین اثرها ----------
  const idleEl = () => (audio.current === elA.current ? elB.current : elA.current);

  const newHls = useCallback((url: string, el: HTMLAudioElement, slot?: { failed: boolean }) => {
    const Lib = HlsLib.current!; // فراخوان‌ها پیش از این loadHls را تمام کرده‌اند
    const h = new Lib({ enableWorker: true, maxBufferLength: slot ? 30 : 60 });
    h.on(Lib.Events.ERROR, (_e, data) => {
      if (!data.fatal) return;
      // خطای اثر آماده‌شده برای محو: فقط محو لغو می‌شود، نه پخش جاری
      if (hls.current !== h) { if (slot) slot.failed = true; return; }
      if (data.type === Lib.ErrorTypes.NETWORK_ERROR && retries.current < 3) {
        retries.current++;
        setTimeout(() => h.startLoad(), 1000 * retries.current);
        return;
      }
      if (data.type === Lib.ErrorTypes.MEDIA_ERROR && retries.current < 3) {
        retries.current++;
        h.recoverMediaError();
        return;
      }
      setBuffering(false);
      setError("خطا در پخش؛ اتصال را بررسی کنید و دوباره تلاش کنید.");
    });
    h.loadSource(url);
    h.attachMedia(el);
    return h;
  }, []);

  const stopFade = useCallback(() => {
    const r = xfRun.current;
    if (!r) return;
    clearInterval(r.timer);
    xfRun.current = null;
    r.old.pause(); r.oldHls?.destroy(); r.old.removeAttribute("src"); r.old.volume = S.current.volume;
  }, []);

  const cancelPrepare = useCallback(() => {
    prepSeq.current++;
    const p = prepared.current;
    prepared.current = null;
    p?.hls?.destroy();
    const I = idleEl();
    if (p && I && !xfRun.current) { I.pause(); I.removeAttribute("src"); }
  }, []);

  // موتور صدا (Web Audio) برای اکولایزر و ویژوالایزر. عنصرهای صوتی فقط وقتی به گراف وصل می‌شوند که
  // AudioContext واقعاً در حال اجرا باشد؛ وگرنه (مثلاً بدون تعامل کاربر) صدا قطع می‌شد. تا آن موقع پخش عادی ادامه دارد.
  const fxLink = useCallback(() => {
    const fx = fxRef.current, A = elA.current, B = elB.current;
    if (!fx || !A || !B || (fx.ctx as AudioContext).state !== "running") return;
    if (fx.attached(A) && fx.attached(B)) return;
    try { fx.attach(A); fx.attach(B); setFxVer((v) => v + 1); } catch {}
  }, []);
  const fxEnsure = useCallback((): boolean => {
    if (fxRef.current) { fxRef.current.resume().then(fxLink); return true; }
    const A = elA.current, B = elB.current;
    if (!A || !B) return false;
    // با پخش بومی HLS (مثل آیفون) خروجی عنصر صوتی به Web Audio نمی‌رسد
    if (!hlsSupported()) { setFxMsg("اکولایزر در این مرورگر پشتیبانی نمی‌شود (پخش بومی HLS مثل آیفون)."); return false; }
    try {
      const fx = new AudioFx();
      fx.init();
      fxRef.current = fx;
      const ctx = fx.ctx as AudioContext;
      ctx.addEventListener?.("statechange", fxLink);
      fx.resume().then(fxLink);
      fxLink();
      setFxVer((v) => v + 1);
      return true;
    } catch { setFxMsg("ساخت موتور صدا ممکن نشد."); return false; }
  }, [fxLink]);
  // داده لحظه‌ای طیف صدا برای ویژوالایزر؛ اگر موتور صدا وصل نباشد null
  const analyser = useCallback((): AnalyserNode | null => {
    const fx = fxRef.current, el = audio.current;
    if (!fx?.analyser || !el || !fx.attached(el) || (fx.ctx as AudioContext).state !== "running") return null;
    return fx.analyser;
  }, []);

  // ---------- بارگذاری ----------
  const load = useCallback(async (card: Card, opts: { autoplay: boolean; startAt?: number }) => {
    const el = audio.current;
    if (!el) return;
    const token = ++loadSeq.current;
    stopFade(); cancelPrepare();
    setError("");
    setBuffering(true);
    const mse = hlsSupported();
    // کتابخانه و نشانی پخش هم‌زمان گرفته می‌شوند تا شروع پخش دیرتر نشود
    const lib = mse ? loadHls().catch(() => null) : null;
    const streamUrl = card.src ?? (await getStream(card.slug)) ?? card.stream_url;
    if (lib) HlsLib.current = await lib;
    if (token !== loadSeq.current) return;
    if (!streamUrl) { setBuffering(false); setError("پخش این اثر در دسترس نیست."); return; }

    let startAt = opts.startAt ?? 0;
    if (startAt <= 0 && isAuthed()) {
      const p = await clientFetch<{ position_sec: number }>(`/progress/${card.id}`);
      if (token !== loadSeq.current) return;
      const dur = card.duration_sec ?? 0;
      if (p && p.position_sec > 10 && (!dur || p.position_sec < dur - 15)) startAt = p.position_sec;
    }

    hls.current?.destroy();
    hls.current = null;
    resumeAt.current = startAt;
    loadedId.current = card.id;
    retries.current = 0;
    setTime(startAt);
    setLoop({ a: null, b: null });

    if (mse && !HlsLib.current) {
      setBuffering(false);
      setError("پخش‌کننده بارگیری نشد؛ اتصال را بررسی کنید و دوباره تلاش کنید.");
      loadedId.current = null;
      return;
    }
    if (mse) {
      hls.current = newHls(streamUrl, el);
    } else if (el.canPlayType("application/vnd.apple.mpegurl")) {
      el.src = streamUrl;
    } else {
      setBuffering(false);
      setError("مرورگر شما از این فرمت پشتیبانی نمی‌کند.");
      return;
    }
    el.playbackRate = S.current.rate;
    applyVolume();
    if (opts.autoplay) {
      announce("audio");
      if (S.current.eq.on || S.current.leveling) fxEnsure();
      fxRef.current?.resume();
      el.play().catch(() => {});
      post("/events/play", { media_id: card.id });
    }
  }, [applyVolume, getStream, newHls, stopFade, cancelPrepare, fxEnsure]);

  const goTo = useCallback((card: Card) => {
    const cur = S.current.current;
    if (cur && cur.id !== card.id) history.current.push(cur.id);
    setCurrent(card);
    load(card, { autoplay: true });
  }, [load]);

  const play = useCallback(async (card: Card, list?: Card[], startAt?: number) => {
    const q = dedupe(list && list.length ? list : [card]);
    if (!q.some((x) => x.id === card.id)) q.unshift(card);
    setQueue(q);
    const cur = S.current.current;
    if (cur && cur.id !== card.id) history.current.push(cur.id);
    setCurrent(card);
    await load(card, { autoplay: true, startAt });
  }, [load]);

  // ---------- صف و نوبت بعدی ----------
  const pickNext = useCallback((): Card | null => {
    const { queue: q, current: cur, repeat: rep, shuffle: sh } = S.current;
    if (!cur || q.length === 0) return null;
    if (sh && q.length > 1) {
      const played = new Set([...history.current, cur.id]);
      let cands = q.filter((x) => !played.has(x.id));
      if (!cands.length) {
        if (rep !== "all") return null;
        history.current = [];
        cands = q.filter((x) => x.id !== cur.id);
      }
      return cands[Math.floor(Math.random() * cands.length)];
    }
    const i = q.findIndex((x) => x.id === cur.id);
    if (i + 1 < q.length) return q[i + 1];
    return rep === "all" ? q[0] : null;
  }, []);

  // اثر بعدی را روی عنصر صوتی دوم آماده می‌کند (بی‌صدا)
  const prepare = useCallback(async () => {
    const n = planned.current;
    const I = idleEl();
    if (!n || !I || xfRun.current || !hlsSupported() || prepared.current?.id === n.id) return;
    cancelPrepare();
    const token = ++prepSeq.current;
    const slot = { id: n.id, hls: null as Hls | null, failed: false };
    prepared.current = slot;
    const url = n.src ?? (await getStream(n.slug));
    HlsLib.current = await loadHls().catch(() => null);
    if (token !== prepSeq.current) return;
    if (!url || !HlsLib.current) { slot.failed = true; return; }
    I.volume = 0; I.muted = S.current.muted; I.playbackRate = S.current.rate;
    slot.hls = newHls(url, I, slot);
  }, [cancelPrepare, getStream, newHls]);

  // عنصر آماده را فعال می‌کند و صدای دو اثر را با منحنی توان برابر درهم محو می‌کند
  const startCrossfade = useCallback(() => {
    const n = planned.current, prep = prepared.current, old = audio.current, I = idleEl(), cur = S.current.current;
    const secs = S.current.xf;
    if (!n || !prep || prep.id !== n.id || prep.failed || !prep.hls || !old || !I || !cur || xfRun.current || secs <= 0) return;
    const oldHls = hls.current;
    history.current.push(cur.id);
    audio.current = I; hls.current = prep.hls; prepared.current = null; prepSeq.current++;
    loadedId.current = n.id; resumeAt.current = 0; restoredAt.current = 0; retries.current = 0;
    setCurrent(n); setTime(0); setDuration(n.duration_sec ?? 0); setBuffered(0); setLoop({ a: null, b: null }); setError("");
    fxRef.current?.resume();
    I.play().catch(() => {});
    post("/events/play", { media_id: n.id });
    const t0 = performance.now();
    const timer = setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / (secs * 1000));
      const v = S.current.volume;
      I.volume = v * Math.sin((p * Math.PI) / 2);
      old.volume = v * Math.cos((p * Math.PI) / 2);
      if (p >= 1) { stopFade(); I.volume = v; }
    }, 80);
    xfRun.current = { old, oldHls, timer };
  }, [stopFade]);

  const seek = useCallback((t: number) => {
    const el = audio.current;
    const cur = S.current.current;
    if (!el || !cur) return;
    const v = Math.max(0, t);
    if (loadedId.current !== cur.id) { restoredAt.current = v; setTime(v); return; }
    el.currentTime = v;
  }, []);

  const skip = useCallback((sec: number) => {
    const el = audio.current;
    if (!el) return;
    const max = isFinite(el.duration) ? el.duration : Infinity;
    seek(Math.min(max, Math.max(0, el.currentTime + sec)));
  }, [seek]);

  const next = useCallback(() => {
    const n = planned.current ?? pickNext();
    planned.current = null;
    if (!n) return;
    if (n.id === S.current.current?.id) { seek(0); audio.current?.play().catch(() => {}); return; }
    goTo(n);
  }, [pickNext, goTo, seek]);

  const prev = useCallback(() => {
    const el = audio.current;
    const { queue: q, current: cur, shuffle: sh } = S.current;
    if (!cur) return;
    if ((el?.currentTime ?? 0) > 3) { seek(0); return; }
    if (sh && history.current.length) {
      const id = history.current.pop()!;
      const c = q.find((x) => x.id === id);
      if (c) { setCurrent(c); load(c, { autoplay: true }); return; }
    }
    const i = q.findIndex((x) => x.id === cur.id);
    if (i > 0) { setCurrent(q[i - 1]); load(q[i - 1], { autoplay: true }); } else seek(0);
  }, [seek, load]);

  const toggle = useCallback(() => {
    const el = audio.current;
    const cur = S.current.current;
    if (!el || !cur) return;
    if (loadedId.current !== cur.id) {
      load(cur, { autoplay: true, startAt: restoredAt.current });
      restoredAt.current = 0;
      return;
    }
    if (el.paused) { announce("audio"); fxRef.current?.resume(); el.play().catch(() => {}); } else { stopFade(); el.pause(); }
  }, [load, stopFade]);

  const retry = useCallback(() => {
    const cur = S.current.current;
    if (!cur) return;
    streamCache.current.delete(cur.slug);
    skips.current = 0; setSkipIn(null);
    load(cur, { autoplay: true, startAt: Math.floor(audio.current?.currentTime ?? 0) });
  }, [load]);

  const enqueue = useCallback((c: Card, playNext = false) => {
    const { current: cur, queue: q } = S.current;
    if (!cur) { play(c, [c]); return; }
    const rest = q.filter((x) => x.id !== c.id);
    const i = rest.findIndex((x) => x.id === cur.id);
    rest.splice(playNext ? i + 1 : rest.length, 0, c);
    setQueue(rest);
  }, [play]);

  // افزودن گروهی به انتهای صف (نتایج جست‌وجو و لیست‌های پخش)
  const enqueueMany = useCallback((cards: Card[]): number => {
    const { current: cur, queue: q } = S.current;
    const have = new Set(q.map((x) => x.id));
    const fresh = dedupe(cards).filter((c) => !have.has(c.id));
    if (!cur) { if (cards.length) play(cards[0], cards); return dedupe(cards).length; }
    if (fresh.length) setQueue([...q, ...fresh]);
    return fresh.length;
  }, [play]);

  const removeAt = useCallback((i: number) => {
    const { queue: q, current: cur } = S.current;
    if (!q[i] || q[i].id === cur?.id) return;
    setQueue(q.filter((_, j) => j !== i));
  }, []);

  const move = useCallback((i: number, dir: -1 | 1) => {
    const q = [...S.current.queue];
    const j = i + dir;
    if (j < 0 || j >= q.length) return;
    [q[i], q[j]] = [q[j], q[i]];
    setQueue(q);
  }, []);

  const clearQueue = useCallback(() => { const c = S.current.current; setQueue(c ? [c] : []); history.current = []; }, []);
  const playAt = useCallback((i: number) => { const c = S.current.queue[i]; if (c) goTo(c); }, [goTo]);

  // ---------- تنظیمات ----------
  const setRate = useCallback((r: number) => { setRateState(r); if (audio.current) audio.current.playbackRate = r; savePrefs({ rate: r }); }, []);
  const setVolume = useCallback((v: number) => {
    const x = Math.min(1, Math.max(0, v));
    setVolumeState(x);
    if (x > 0) setMuted(false);
    if (audio.current) { audio.current.volume = x; if (x > 0) audio.current.muted = false; }
    savePrefs({ volume: x, muted: x === 0 });
  }, []);
  const toggleMute = useCallback(() => { const m = !S.current.muted; setMuted(m); if (audio.current) audio.current.muted = m; savePrefs({ muted: m }); }, []);
  const setRepeat = useCallback((r: Repeat) => { setRepeatState(r); savePrefs({ repeat: r }); }, []);
  const toggleShuffle = useCallback(() => { const s = !S.current.shuffle; setShuffle(s); history.current = []; savePrefs({ shuffle: s }); }, []);

  const setSleep = useCallback((m: number | "end") => {
    if (m === "end") setSleepState({ mode: "end" });
    else if (m > 0) setSleepState({ mode: "time", at: Date.now() + m * 60000 });
    else { setSleepState(null); applyVolume(); }
  }, [applyVolume]);

  const setLoopA = useCallback(() => setLoop({ a: audio.current?.currentTime ?? 0, b: null }), []);
  const setLoopB = useCallback(() => {
    const t = audio.current?.currentTime ?? 0;
    setLoop((l) => (l.a !== null && t > l.a + 1 ? { a: l.a, b: t } : l));
  }, []);
  const clearLoop = useCallback(() => setLoop({ a: null, b: null }), []);

  const setEqOn = useCallback((on: boolean) => {
    if (on && !fxEnsure()) return;
    setFxMsg(""); setEq((e) => ({ ...e, on })); savePrefs({ eqOn: on }); fxRef.current?.resume();
  }, [fxEnsure]);
  const setPreset = useCallback((k: string) => {
    const g = PRESETS[k]?.gains;
    if (!g) return;
    setEq((e) => ({ ...e, preset: k, gains: g.slice() })); savePrefs({ eqPreset: k, eqGains: g.slice() });
  }, []);
  const setBand = useCallback((i: number, v: number) => {
    const g = S.current.eq.gains.slice();
    g[i] = clampGain(v);
    setEq((e) => ({ ...e, preset: "custom", gains: g })); savePrefs({ eqPreset: "custom", eqGains: g });
  }, []);
  const setLeveling = useCallback((on: boolean) => {
    if (on && !fxEnsure()) return;
    setFxMsg(""); setLevelingS(on); savePrefs({ leveling: on }); fxRef.current?.resume();
  }, [fxEnsure]);
  const setCrossfade = useCallback((sec: number) => {
    if (sec > 0 && !xfOk) { setFxMsg("محو بین اثرها در این مرورگر پشتیبانی نمی‌شود (مثلاً آیفون، که کنترل صدا ندارد)."); return; }
    setFxMsg(""); setXfS(sec); savePrefs({ crossfade: sec });
    if (sec === 0) cancelPrepare();
  }, [xfOk, cancelPrepare]);
  fn.current = { goTo, pickNext, prepare, startCrossfade, fxEnsure };

  // ---------- اثرها ----------
  // دو عنصر صوتی (برای محو بین اثرها)؛ رویدادها فقط از عنصر فعال به رابط می‌رسند
  useEffect(() => {
    const mk = () => { const a = new Audio(); a.preload = "auto"; (a as HTMLAudioElement & { playsInline?: boolean }).playsInline = true; return a; };
    const A = mk(), B = mk();
    elA.current = A; elB.current = B; audio.current = A;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext;
    const t = new Audio(); t.volume = 0.5;
    setFxOk(hlsSupported() && !!AC);
    setXfOk(hlsSupported() && t.volume === 0.5);

    const bind = (el: HTMLAudioElement) => {
      const act = () => audio.current === el;
      const h: Record<string, () => void> = {
        play: () => { if (act()) { setPlaying(true); if (hlsSupported()) fn.current.fxEnsure(); } },
        pause: () => { if (act()) setPlaying(false); },
        playing: () => { if (!act()) return; setBuffering(false); setError(""); retries.current = 0; skips.current = 0; },
        waiting: () => { if (act()) setBuffering(true); },
        canplay: () => { if (act()) setBuffering(false); },
        error: () => { if (act() && !hls.current) { setBuffering(false); setError("خطا در پخش؛ دوباره تلاش کنید."); } },
        progress: () => {
          if (!act()) return;
          let end = 0;
          for (let i = 0; i < el.buffered.length; i++) if (el.buffered.start(i) <= el.currentTime + 0.5) end = Math.max(end, el.buffered.end(i));
          setBuffered(end);
        },
        timeupdate: () => {
          if (!act()) return;
          setTime(el.currentTime);
          const st = S.current;
          const { a, b } = st.loop;
          if (a !== null && b !== null && el.currentTime >= b) { el.currentTime = a; return; }
          // محو بین اثرها: آماده‌سازی چند ثانیه زودتر، شروع محو نزدیک پایان
          const d = el.duration;
          if (st.xf > 0 && !xfRun.current && isFinite(d) && d >= st.xf * 3 && st.repeat !== "one" && a === null && st.sleep?.mode !== "end") {
            const rem = d - el.currentTime;
            if (rem > 0 && rem <= st.xf + 12 && !prepared.current && planned.current) fn.current.prepare();
            if (rem > 0 && rem <= st.xf + 0.25) fn.current.startCrossfade();
          }
        },
        durationchange: () => { if (act() && isFinite(el.duration)) setDuration(el.duration); },
        loadedmetadata: () => {
          if (!act()) return;
          setDuration(isFinite(el.duration) ? el.duration : 0);
          if (resumeAt.current > 0) { el.currentTime = resumeAt.current; resumeAt.current = 0; }
        },
        ended: () => {
          if (!act()) return;
          const st = S.current;
          if (st.repeat === "one") { el.currentTime = 0; el.play().catch(() => {}); return; }
          if (st.sleep?.mode === "end") { setSleepState(null); return; }
          const n = planned.current ?? fn.current.pickNext();
          planned.current = null;
          if (n) fn.current.goTo(n);
        },
      };
      Object.entries(h).forEach(([k, f]) => el.addEventListener(k, f));
      return () => Object.entries(h).forEach(([k, f]) => el.removeEventListener(k, f));
    };
    const un = [bind(A), bind(B)];
    return () => {
      un.forEach((u) => u());
      [A, B].forEach((e) => { e.pause(); e.removeAttribute("src"); });
      hls.current?.destroy(); prepared.current?.hls?.destroy();
      if (xfRun.current) { clearInterval(xfRun.current.timer); xfRun.current = null; }
    };
  }, []);

  // اعمال تنظیمات اکولایزر روی گراف صدا
  useEffect(() => { fxRef.current?.apply({ on: eq.on, gains: eq.gains, leveling }); }, [eq, leveling, fxVer]);

  // اثر بعدی از قبل تعیین می‌شود (در حالت تصادفی هم همان پخش می‌شود) تا بتوان آن را پیش‌بارگذاری کرد
  useEffect(() => {
    const n = repeat === "one" ? null : pickNext();
    planned.current = n;
    setUpNext(n && n.id !== current?.id ? n : null);
  }, [current, queue, repeat, shuffle, pickNext]); // eslint-disable-line react-hooks/exhaustive-deps

  // پیش‌بارگذاری: نزدیک پایان اثر جاری، نشانی پخش و فهرست HLS اثر بعدی گرم می‌شود
  useEffect(() => {
    const n = planned.current;
    if (!n || !playing || !duration || prefetched.current === n.id) return;
    if (duration - time > 40 && time / duration < 0.6) return;
    prefetched.current = n.id;
    getStream(n.slug).then((url) => { if (url) fetch(url).catch(() => {}); });
    if (n.cover_url) { const im = new Image(); im.src = n.cover_url; }
  }, [Math.floor(time / 5), playing, duration, upNext, getStream]); // eslint-disable-line react-hooks/exhaustive-deps

  // خطای پخش: در صف، بعد از چند ثانیه به اثر بعدی برو (حداکثر ۳ بار پشت‌سرهم)
  useEffect(() => {
    if (!error) { setSkipIn(null); return; }
    if (planned.current && skips.current < 3) setSkipIn(5);
  }, [error]);
  useEffect(() => {
    if (skipIn === null) return;
    if (skipIn <= 0) {
      setSkipIn(null);
      const n = planned.current ?? pickNext();
      if (n) { skips.current++; planned.current = null; goTo(n); }
      return;
    }
    const id = setTimeout(() => setSkipIn((x) => (x === null ? x : x - 1)), 1000);
    return () => clearTimeout(id);
  }, [skipIn, goTo, pickNext]);
  const cancelSkip = useCallback(() => { skips.current = 3; setSkipIn(null); }, []);

  // بعد از وصل شدن اینترنت، اگر خطا داشتیم دوباره تلاش کن
  useEffect(() => {
    const on = () => { if (S.current.current && error) retry(); };
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [error, retry]);

  // بازیابی تنظیمات و صف از آخرین نشست
  useEffect(() => {
    const p = loadPrefs();
    setRateState(p.rate); setVolumeState(p.volume); setMuted(p.muted); setRepeatState(p.repeat); setShuffle(p.shuffle);
    setEq({ on: p.eqOn, preset: p.eqPreset, gains: p.eqGains }); setLevelingS(p.leveling); setXfS(p.crossfade);
    prefsLoaded.current = true;
    try {
      const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "null");
      if (raw?.v === 1 && Array.isArray(raw.items) && raw.items.length) {
        const items: Card[] = raw.items;
        const cur = items.find((c) => c.id === raw.currentId) ?? items[0];
        setQueue(items); setCurrent(cur);
        restoredAt.current = Number(raw.time) || 0;
        setTime(restoredAt.current); setDuration(cur.duration_sec ?? 0);
      }
    } catch {}
    const el = audio.current;
    if (el) { el.volume = p.volume; el.muted = p.muted; el.playbackRate = p.rate; }
  }, []);

  const persist = useCallback(() => {
    const { current: cur, queue: q } = S.current;
    if (!cur) return;
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify({
        v: 1, items: q.slice(0, 200), currentId: cur.id,
        time: loadedId.current === cur.id ? Math.floor(audio.current?.currentTime ?? 0) : restoredAt.current,
      }));
    } catch {}
  }, []);

  useEffect(() => { persist(); }, [current, queue, persist]);
  useEffect(() => {
    if (!playing) { persist(); return; }
    const id = setInterval(persist, 5000);
    return () => clearInterval(id);
  }, [playing, persist]);
  useEffect(() => {
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, [persist]);

  // بستن پخش‌کننده: پخش متوقف و نوار مخفی می‌شود (صف و جای پخش می‌ماند؛ با اولین پخش دوباره باز می‌شود)
  // زمان دقیق پخش (برای ثبت زمان مصرع‌ها؛ timeupdate فقط حدود ۴ بار در ثانیه است)
  const now = useCallback(() => audio.current?.currentTime ?? 0, []);
  const close = useCallback(() => { stopFade(); audio.current?.pause(); setExpanded(false); setClosed(true); }, [stopFade]);
  useEffect(() => { if (playing) setClosed(false); }, [playing]);
  // با شروع ویدئو، پلیر صوتی خودکار بسته می‌شود
  useEffect(() => onAnnounce((k) => { if (k === "video") close(); }), [close]);

  // تایمر خواب با محو شدن تدریجی صدا در ۱۰ ثانیه آخر
  useEffect(() => {
    if (sleep?.mode !== "time") return;
    const id = setInterval(() => {
      const left = sleep.at - Date.now();
      const el = audio.current;
      if (left <= 0) { stopFade(); el?.pause(); setSleepState(null); applyVolume(); }
      else if (left < 10000 && el) el.volume = S.current.volume * (left / 10000);
    }, 500);
    return () => clearInterval(id);
  }, [sleep, applyVolume, stopFade]);

  // ذخیره موقعیت پخش هر ۱۵ ثانیه (فقط کاربر واردشده)
  useEffect(() => {
    if (!playing || !current || !isAuthed()) return;
    const id = setInterval(() => {
      clientFetch(`/progress/${current.id}`, { method: "PUT", body: JSON.stringify({ position_sec: Math.floor(audio.current?.currentTime ?? 0) }) });
    }, 15000);
    return () => clearInterval(id);
  }, [playing, current]);

  // صفحه قفل و کلیدهای رسانه
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({
      title: current.title, artist: current.artist?.name ?? "Plan3", album: "Plan3",
      artwork: current.cover_url ? [96, 192, 384, 512].map((s) => ({ src: current.cover_url!, sizes: `${s}x${s}` })) : [],
    });
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => { try { ms.setActionHandler(a, h); } catch {} };
    set("play", () => toggle());
    set("pause", () => { stopFade(); audio.current?.pause(); });
    set("nexttrack", () => next());
    set("previoustrack", () => prev());
    set("seekbackward", (d) => skip(-(d.seekOffset ?? 10)));
    set("seekforward", (d) => skip(d.seekOffset ?? 10));
    set("seekto", (d) => { if (d.seekTime != null) seek(d.seekTime); });
  }, [current, toggle, next, prev, skip, seek, stopFade]);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !duration || !isFinite(duration)) return;
    try { navigator.mediaSession.setPositionState({ duration, position: Math.min(time, duration), playbackRate: rate }); } catch {}
  }, [Math.floor(time / 2), duration, rate]); // eslint-disable-line react-hooks/exhaustive-deps

  // میان‌برهای صفحه‌کلید
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A|VIDEO)$/.test(t.tagName))) return;
      if (!S.current.current) return;
      const key = e.key.toLowerCase();
      const act: Record<string, () => void> = {
        " ": toggle, k: toggle, j: () => skip(-10), l: () => skip(10), arrowleft: () => skip(-5), arrowright: () => skip(5),
        arrowup: () => setVolume(S.current.volume + 0.05), arrowdown: () => setVolume(S.current.volume - 0.05),
        m: toggleMute, n: next, p: prev, s: toggleShuffle,
        r: () => setRepeat(S.current.repeat === "off" ? "all" : S.current.repeat === "all" ? "one" : "off"),
        ">": () => setRate(Math.min(2, Math.round((S.current.rate + 0.25) * 100) / 100)),
        "<": () => setRate(Math.max(0.5, Math.round((S.current.rate - 0.25) * 100) / 100)),
      };
      if (act[key]) { e.preventDefault(); act[key](); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [toggle, skip, setVolume, toggleMute, next, prev, toggleShuffle, setRepeat, setRate]);

  const index = current ? queue.findIndex((q) => q.id === current.id) : -1;
  const value: Ctx = useMemo(() => ({
    current, queue, index, playing, buffering, error, time, duration, buffered, rate, volume, muted, repeat, shuffle, loop,
    sleep, sleepAt: sleep?.mode === "time" ? sleep.at : null, expanded, closed, close, now, upNext, skipIn, cancelSkip,
    fx: { supported: fxOk, xfSupported: xfOk, msg: fxMsg, eqOn: eq.on, preset: eq.preset, gains: eq.gains, leveling, crossfade: xf },
    setEqOn, setPreset, setBand, setLeveling, setCrossfade,
    play, toggle, next, prev, seek, skip, setRate, setVolume, toggleMute, setRepeat, toggleShuffle, setSleep,
    setLoopA, setLoopB, clearLoop, enqueue, enqueueMany, removeAt, move, clearQueue, playAt, retry, setExpanded, analyser,
  }), [current, queue, index, playing, buffering, error, time, duration, buffered, rate, volume, muted, repeat, shuffle, loop, sleep, expanded, closed, close, now, upNext, skipIn, cancelSkip, fxOk, xfOk, fxMsg, eq, leveling, xf, setEqOn, setPreset, setBand, setLeveling, setCrossfade,
    play, toggle, next, prev, seek, skip, setRate, setVolume, toggleMute, setRepeat, toggleShuffle, setSleep,
    setLoopA, setLoopB, clearLoop, enqueue, enqueueMany, removeAt, move, clearQueue, playAt, retry, analyser]);

  return (
    <PlayerCtx.Provider value={value}>
      {children}
      <PlayerBar />
      <NowPlaying />
    </PlayerCtx.Provider>
  );
}
