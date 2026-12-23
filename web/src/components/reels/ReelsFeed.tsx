"use client";

import Link from "@/components/Link";
import { memo, RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import FollowButton from "@/components/FollowButton";
import MediaMenu from "@/components/menu/MediaMenu";
import Avatar from "@/components/Avatar";
import ReelComments from "./ReelComments";
import { clientFetch, isAuthed, post, refreshSession } from "@/lib/client";
import { tryPlay } from "@/lib/autoplay";
import { keyOf, wq } from "@/lib/watch-queue";
import { learnOn, loadPrivacy } from "@/lib/privacy";

export type Reel = {
  id: number; slug: string; caption: string; cover_url: string; video_url: string; video_url_sd: string; duration_sec: number; views: number;
  media_id: number; media_kind: "audio" | "video"; media_duration: number; media_slug: string; media_title: string; artist: string; artist_slug: string; artist_id: number; likes: number; liked: boolean; reason?: string;
};
type Page = { items: Reel[]; next_cursor: number | null; need_login?: boolean };
type Tab = "foryou" | "new" | "popular" | "followed";

const fa = (n: number) => Number(n).toLocaleString("fa-IR");
const MUTE_KEY = "p3_reel_muted";

// اینترنت ضعیف یا حالت صرفه‌جویی در داده ← نسخه سبک ۷۲۰p
function lowBandwidth(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (!!c.saveData || ["slow-2g", "2g", "3g"].includes(c.effectiveType ?? ""));
}

type ItemProps = {
  r: Reel; index: number; active: number; muted: boolean; forced: boolean; root: RefObject<HTMLDivElement | null>;
  onActive: (i: number) => void; onMute: (m: boolean) => void; onBlocked: () => void; cmOpen: boolean; onComments: () => void;
};

const ReelItem = memo(function ReelItem({ r, index, active, muted, forced, root, onActive, onMute, onBlocked, cmOpen, onComments }: ItemProps) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLInputElement>(null);
  const fill = useRef<HTMLElement>(null);
  const prevPaused = useRef(false);
  const undo = useRef<(() => void) | null>(null);
  const [blocked, setBlocked] = useState(false);
  const lastTap = useRef(0);
  const tapT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [liked, setLiked] = useState(r.liked);
  const [likes, setLikes] = useState(Number(r.likes));
  const [paused, setPaused] = useState(false);
  const [flash, setFlash] = useState<"" | "play" | "pause">("");
  const [burst, setBurst] = useState(0);
  const [wait, setWait] = useState(false);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState("");
  const [src, setSrc] = useState("");
  const [cm, setCm] = useState<number | null>(null);

  const isActive = index === active;
  // تعداد نظرها فقط برای ریلز فعال و فقط یک‌بار گرفته می‌شود
  useEffect(() => {
    if (!isActive || cm !== null) return;
    let alive = true;
    clientFetch<{ total: number }>(`/media/${r.media_slug}/comments?page=1&sort=new`).then((d) => { if (alive && d) setCm(Number(d.total)); });
    return () => { alive = false; };
  }, [isActive, cm, r.media_slug]);

  const near = Math.abs(index - active) <= 1;

  // فقط ریلز فعلی و همسایه‌هایش منبع ویدئو دارند؛ بقیه فقط پوستر (کاهش حافظه و مصرف داده)
  useEffect(() => { setSrc(near ? (lowBandwidth() && r.video_url_sd ? r.video_url_sd : r.video_url) : ""); }, [near, r.video_url, r.video_url_sd]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) onActive(index); }, { root: root.current, threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, [index, onActive, root]);

  // پخش خودکار فقط برای ریلز فعال. اگر مرورگر پخش با صدا را نپذیرد، بی‌صدا ادامه می‌دهیم (و تنظیم صدای کاربر دست نمی‌خورد)؛
  // اگر بی‌صدا هم ممنوع بود (مثلاً حالت کم‌مصرف آیفون)، دکمه پخش نشان داده می‌شود.
  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    let alive = true;
    v.muted = muted;
    if (isActive && !paused) {
      tryPlay(v).then((res) => {
        if (!alive) return;
        if (res === "muted") onBlocked();
        else if (res === "blocked") setBlocked(true);
        else if (res === "playing") setBlocked(false);
      });
    } else v.pause();
    if (!isActive && v.currentTime > 0) v.currentTime = 0;
    return () => { alive = false; };
  }, [isActive, paused, muted, src, onBlocked]);

  // با رفتن تب به پس‌زمینه متوقف و با برگشتن ادامه می‌یابد (صرفه‌جویی در داده و باتری)
  useEffect(() => {
    const h = () => {
      const v = vid.current;
      if (!v || !isActive) return;
      if (document.hidden) v.pause();
      else if (!paused && !blocked) tryPlay(v);
    };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, [isActive, paused, blocked]);

  // شمارش بازدید بعد از ۱٫۵ ثانیه ماندن روی ریلز
  useEffect(() => {
    if (!isActive) return;
    const t = setTimeout(() => post(`/reels/${r.id}/view`), 1500);
    return () => clearTimeout(t);
  }, [isActive, r.id]);

  useEffect(() => { if (!isActive) { setPaused(false); setBlocked(false); } }, [isActive]);

  // مدت تماشای واقعی برای یادگیری پیشنهادها (فقط کاربر واردشده): فقط زمانی که ویدئو واقعاً پخش می‌شود شمرده می‌شود،
  // پرش و عقب‌وجلو کردن شمرده نمی‌شود، و موقع رفتن به ریلز دیگر یا بستن صفحه ارسال می‌شود.
  useEffect(() => {
    if (!isActive) return;
    const v = vid.current;
    if (!v) return;
    const st = { sec: 0, last: v.currentTime, loops: 0, started: false, done: false };
    const dur = () => (v.duration && isFinite(v.duration) ? v.duration : Number(r.duration_sec) || 0);
    const send = () => {
      if (!isAuthed() || !learnOn() || !st.started || st.sec < 0.3) return;
      clientFetch(`/reels/${r.id}/watch`, {
        method: "POST", keepalive: true,
        body: JSON.stringify({ watched: Math.round(st.sec * 10) / 10, duration: Math.round(dur() * 10) / 10, loops: st.loops }),
      });
    };
    const onPlaying = () => { st.started = true; st.last = v.currentTime; };
    const onTime = () => {
      const t = v.currentTime, d = t - st.last, prev = st.last;
      st.last = t;
      if (!st.started || v.paused) return;
      if (d > 0 && d < 1.5) st.sec += d;
      else if (d < -0.5 && dur() > 0 && prev > dur() - 1.5) st.loops++; // برگشت خودکار به ابتدا (نه عقب‌زدن دستی)
      if (!st.done && (st.loops >= 1 || (dur() > 0 && st.sec >= 0.8 * dur()))) { st.done = true; send(); }
    };
    const onHide = () => { if (document.visibilityState === "hidden") send(); };
    v.addEventListener("playing", onPlaying);
    v.addEventListener("timeupdate", onTime);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", send);
    return () => {
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("timeupdate", onTime);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", send);
      send();
    };
  }, [isActive, r.id, !!src]); // eslint-disable-line react-hooks/exhaustive-deps

  const like = useCallback(async (force?: boolean) => {
    if (!isAuthed()) { router.push("/login?next=" + encodeURIComponent("/reels/" + r.slug)); return; }
    if (force && liked) return;
    const res = await clientFetch<{ liked: boolean }>(`/like/reel/${r.id}`, { method: "POST" });
    if (res) { setLiked(res.liked); setLikes((n) => n + (res.liked ? 1 : -1)); }
  }, [liked, r.id, r.slug, router]);

  // یک ضربه: پخش یا توقف همان لحظه (فراخوانی play باید داخل رویداد لمس باشد تا سافاری بپذیرد)؛
  // دو ضربه پشت‌سرهم: ضربه اول لغو می‌شود و ریلز پسندیده می‌شود.
  function tap() {
    const v = vid.current;
    const now = Date.now();
    if (blocked && v) { v.muted = muted; setPaused(false); v.play().then(() => setBlocked(false)).catch(() => {}); return; }
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      undo.current?.(); undo.current = null;
      setBurst((b) => b + 1); like(true);
      return;
    }
    lastTap.current = now;
    if (!v) return;
    if (v.paused) { setPaused(false); v.play().catch(() => {}); undo.current = () => { setPaused(true); v.pause(); }; }
    else { setPaused(true); v.pause(); undo.current = () => { setPaused(false); v.play().catch(() => {}); }; }
  }

  // صدا را همین لحظه و داخل رویداد لمس باز می‌کند
  function unmuteNow() {
    const v = vid.current;
    if (v) { v.muted = false; v.play().catch(() => {}); }
    onMute(false);
  }

  // نشانگر لحظه‌ای پخش و توقف فقط وقتی وضعیت واقعاً عوض شد
  useEffect(() => {
    if (prevPaused.current === paused) return;
    prevPaused.current = paused;
    if (!isActive) return;
    setFlash(paused ? "pause" : "play");
    const t = setTimeout(() => setFlash(""), 600);
    return () => clearTimeout(t);
  }, [paused, isActive]);

  // کلید Space از سمت فهرست
  useEffect(() => {
    if (!isActive) return;
    const h = () => setPaused((p) => !p);
    window.addEventListener("p3-reel-toggle", h);
    return () => window.removeEventListener("p3-reel-toggle", h);
  }, [isActive]);

  async function share() {
    const url = `${location.origin}/reels/${r.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: r.caption || r.media_title, url });
      else { await navigator.clipboard.writeText(url); setNote("لینک کپی شد."); setTimeout(() => setNote(""), 2000); }
    } catch {}
  }

  const long = r.caption.length > 90;
  return (
    <div className="reel-row">
    <div className="reel" ref={box} data-i={index}>
      {src ? (
        <video ref={vid} src={src} poster={r.cover_url || undefined} loop muted={muted} playsInline preload={isActive || index === active + 1 ? "auto" : "metadata"}
          onClick={tap} onWaiting={() => setWait(true)} onPlaying={() => setWait(false)} onCanPlay={() => setWait(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration && fill.current) fill.current.style.transform = `scaleX(${v.currentTime / v.duration})`;
            if (bar.current && v.duration && document.activeElement !== bar.current) bar.current.value = String(v.currentTime);
          }}
          onLoadedMetadata={(e) => { if (bar.current) bar.current.max = String(e.currentTarget.duration || 0); }} />
      ) : (
        <div className="reel-poster" style={r.cover_url ? { backgroundImage: `url(${r.cover_url})` } : undefined} onClick={() => onActive(index)} />
      )}

      {blocked && isActive && <button className="reel-bigplay" aria-label="پخش" onClick={tap}><Icon name="play" size={40} /></button>}
      {forced && isActive && !blocked && <button className="reel-unmute" onClick={unmuteNow}><Icon name="vol" size={18} />برای شنیدن صدا ضربه بزنید</button>}
      {wait && isActive && <div className="reel-spin" role="status" aria-label="در حال بارگذاری" />}
      {flash && <div className="reel-flash" aria-hidden><Icon name={flash === "pause" ? "pause" : "play"} size={44} /></div>}
      {burst > 0 && <div key={burst} className="reel-heart" aria-hidden><Icon name="heart" size={96} /></div>}

      <button className="reel-mute" aria-label={muted ? "پخش با صدا" : "قطع صدا"} onClick={() => onMute(!muted)}><Icon name={muted ? "volmute" : "vol"} size={22} /></button>

      <div className="info">
        {r.reason && <small className="reel-why">{r.reason}</small>}
        <div className="reel-artist">
          {r.artist_slug ? <Link href={`/artists/${r.artist_slug}`}><b>{r.artist}</b></Link> : <b>{r.artist}</b>}
          {r.artist_id > 0 && <FollowButton type="artist" id={Number(r.artist_id)} next={`/reels/${r.slug}`} />}
        </div>
        {r.caption && (
          <p className={more ? "" : "clamp"}>
            {r.caption}{long && <button className="linkbtn" onClick={() => setMore(!more)}>{more ? " کمتر" : " بیشتر"}</button>}
          </p>
        )}
        <Link href={`/m/${r.media_slug}`} className="btn">نسخه کامل: {r.media_title}</Link>
        {note && <small role="status" className="muted">{note}</small>}
      </div>

      <input ref={bar} className="reel-seek" type="range" min={0} max={r.duration_sec || 0} step={0.1} defaultValue={0} dir="ltr" aria-label="موقعیت پخش"
        onChange={(e) => { if (vid.current) vid.current.currentTime = +e.target.value; }} />
      <i className="reel-bar" aria-hidden><b ref={fill} /></i>
    </div>
      <div className="side">
        <button aria-label={liked ? "برداشتن پسند" : "پسندیدن"} aria-pressed={liked} onClick={() => like()} style={{ color: liked ? "var(--red)" : undefined }}>
          <span className="sb"><Icon name="heart" size={26} /></span><small>{fa(likes)}</small>
        </button>
        <button aria-label="نظرات" aria-expanded={cmOpen && isActive} className={cmOpen && isActive ? "on" : ""} onClick={onComments}>
          <span className="sb"><Icon name="comment" size={26} /></span><small>{cm === null ? "نظرات" : fa(cm)}</small>
        </button>
        <button aria-label="اشتراک‌گذاری" onClick={share}><span className="sb"><Icon name="share" size={24} /></span><small>اشتراک</small></button>
        <MediaMenu className="reel-mm" card={{ id: Number(r.media_id), slug: r.media_slug, title: r.media_title, kind: r.media_kind, cover_url: r.cover_url || undefined, artist: r.artist ? { name: r.artist, slug: r.artist_slug } : null, duration_sec: Number(r.media_duration) }}
          reel={{ id: r.id, slug: r.slug, video_url: r.video_url, liked, onLike: () => like() }} />
        {r.artist_slug && <Link href={`/artists/${r.artist_slug}`} className="side-av" aria-label={r.artist}><Avatar name={r.artist} id={Number(r.artist_id)} size={44} /></Link>}
      </div>
    </div>
  );
});

export default function ReelsFeed({ initial }: { initial?: Reel }) {
  const root = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("new");
  const [items, setItems] = useState<Reel[]>(initial ? [initial] : []);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [err, setErr] = useState(false);
  const [active, setActive] = useState(0);
  const [muted, setMutedS] = useState(true);
  const [forced, setForced] = useState(false);
  const first = useRef(true);
  const [ready, setReady] = useState(false);
  const skipTab = useRef(false);
  const seq = useRef(0);
  const [cmOpen, setCmOpen] = useState(false);
  const toggleCm = useCallback(() => setCmOpen((o) => !o), []);
  const closeCm = useCallback(() => setCmOpen(false), []);

  useEffect(() => {
    try { if (localStorage.getItem(MUTE_KEY) === "0") setMutedS(false); } catch {}
    // تب شروع: پارامتر t در لینک؛ وگرنه «برای شما» برای کاربر واردشده (و در لینک یک ریلز مشخص، همان ریلز اول می‌آید)
    refreshSession().then((ok) => {
      if (ok) loadPrivacy();
      if (!initial) {
        const t = new URLSearchParams(location.search).get("t");
        if (t === "foryou" || t === "popular" || t === "followed") setTab(t);
        else if (ok) setTab("foryou");
      }
      setReady(true);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setMuted = useCallback((m: boolean) => { setMutedS(m); setForced(false); try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch {} }, []);
  const onBlocked = useCallback(() => setForced(true), []);
  // اولین لمس یا کلید کاربر، محدودیت پخش با صدا را برمی‌دارد
  useEffect(() => {
    const h = () => setForced(false);
    window.addEventListener("pointerdown", h, { passive: true });
    window.addEventListener("keydown", h);
    return () => { window.removeEventListener("pointerdown", h); window.removeEventListener("keydown", h); };
  }, []);

  const load = useCallback(async (t: Tab, cursor: number | null, replace: boolean, exclude?: string) => {
    const my = ++seq.current;
    setLoading(true); setErr(false);
    const q = new URLSearchParams({ tab: t });
    if (cursor) q.set("cursor", String(cursor));
    if (exclude) q.set("exclude", exclude);
    const d = await clientFetch<Page>(`/reels?${q}`);
    if (my !== seq.current) return; // پاسخ تب قبلی
    setLoading(false);
    if (!d) { setErr(true); return; }
    setNeedLogin(!!d.need_login);
    setNext(d.next_cursor);
    setItems((prev) => {
      if (replace) return d.items;
      const seen = new Set(prev.map((x) => x.id));
      return [...prev, ...d.items.filter((x) => !seen.has(x.id))];
    });
  }, []);

  // اولین بار: اگر ریلز مشخصی (لینک اشتراک) داریم، بقیه بعد از آن می‌آید
  useEffect(() => {
    if (!ready) return;
    if (skipTab.current) { skipTab.current = false; return; }
    if (first.current && initial) {
      first.current = false;
      const startTab: Tab = new URLSearchParams(location.search).get("t") === "foryou" ? "foryou" : "new";
      if (startTab !== tab) { skipTab.current = true; setTab(startTab); }
      // حالت صف تماشا (?q=1): ریلزهای صف، بعد از ریلز اول و پیش از فهرست عمومی می‌آیند
      const qmode = new URLSearchParams(location.search).get("q") === "1";
      (async () => {
        if (qmode) {
          const qs = wq.get().filter((x) => x.k === "r" && x.slug !== initial.slug).slice(0, 8);
          const got = (await Promise.all(qs.map((x) => clientFetch<Reel>(`/reels/${x.slug}`)))).filter((x): x is Reel => !!x);
          if (got.length) setItems([initial, ...got]);
          wq.removeMany(qs.map(keyOf));
        }
        load(startTab, null, false, initial.slug);
      })();
      return;
    }
    first.current = false;
    setActive(0);
    load(tab, null, true);
    root.current?.scrollTo({ top: 0 });
  }, [tab, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // بارگذاری ادامه نزدیک انتهای فهرست
  useEffect(() => {
    if (next !== null && !loading && active >= items.length - 3) load(tab, next, false, initial && (tab === "new" || tab === "foryou") ? initial.slug : undefined);
  }, [active, items.length, next, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // رفتن به ریلز قبلی/بعدی. مقصد در pending نگه داشته می‌شود تا چند فشار پشت‌سرهم (قبل از رسیدن اسکرول) درست جمع شوند.
  // فقط خود فهرست اسکرول می‌شود (نه کل صفحه؛ scrollIntoView صفحه را هم جابه‌جا می‌کرد).
  const pending = useRef<number | null>(null);
  const pendingT = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { if (pending.current === active) pending.current = null; }, [active]);
  const go = useCallback((d: 1 | -1) => {
    const box = root.current;
    if (!box) return;
    const base = pending.current ?? active;
    const to = Math.max(0, Math.min(items.length - 1, base + d));
    if (to === base) return;
    const el = box.querySelector<HTMLElement>(`[data-i="${to}"]`)?.parentElement;
    if (!el) return;
    pending.current = to;
    if (pendingT.current) clearTimeout(pendingT.current);
    pendingT.current = setTimeout(() => { pending.current = null; }, 1200);
    const top = box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo({ top, behavior: "smooth" });
  }, [active, items.length]);

  // چرخ ماوس و تاچ‌پد در کامپیوتر (مثل Shorts یوتیوب): هر حرکت چرخ = یک ریلز.
  // بدون این، یک پله چرخ (حدود ۱۰۰ پیکسل) کمتر از نصف ارتفاع ریلز است و scroll-snap آن را به همان ریلز برمی‌گرداند.
  // روی کل ناحیه ریلز (حتی دو طرف ویدئو) کار می‌کند؛ پنل نظرها و منوها اسکرول عادی خودشان را دارند.
  const stage = useRef<HTMLDivElement>(null);
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const w = { acc: 0, last: 0, fired: 0, done: false };
    const h = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest(".reel-cm, [role=menu], [role=dialog], .mm-pop")) return;
      e.preventDefault();
      const now = performance.now();
      // فاصله بیش از ۲۰۰ میلی‌ثانیه = حرکت تازه؛ اینرسی تاچ‌پد ادامه همان حرکت حساب می‌شود
      if (now - w.last > 200) { w.acc = 0; w.done = false; }
      w.last = now;
      if (w.done && now - w.fired < 700) return;
      if (w.done) { w.done = false; w.acc = 0; }
      w.acc += e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
      if (Math.abs(w.acc) >= 40) {
        goRef.current(w.acc > 0 ? 1 : -1);
        w.done = true; w.fired = now; w.acc = 0;
      }
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      const k = e.key.toLowerCase();
      if (k === "arrowdown" || k === "j") { e.preventDefault(); go(1); }
      else if (k === "arrowup" || k === "k") { e.preventDefault(); go(-1); }
      else if (k === "m") setMuted(!muted);
      else if (k === " ") { e.preventDefault(); window.dispatchEvent(new Event("p3-reel-toggle")); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [go, active, muted, setMuted]);

  const empty = !loading && items.length === 0;
  return (
    <>
      <nav className="chips" aria-label="نوع ریلز">
        {([["foryou", "برای شما"], ["new", "جدیدترین"], ["popular", "محبوب‌ترین"], ["followed", "دنبال‌شده‌ها"]] as const).map(([k, l]) => (
          <button key={k} className={`chip ${tab === k ? "on" : ""}`} aria-pressed={tab === k} onClick={() => { if (k !== tab) setTab(k); }}>{l}</button>
        ))}
      </nav>
      {loading && items.length === 0 && <div className="reels" aria-busy="true"><div className="reel skel" /></div>}
      {err && <p role="alert" style={{ color: "#ff8a8d" }}>دریافت ریلز ناموفق بود. <button className="linkbtn" onClick={() => load(tab, null, true)}>تلاش دوباره</button></p>}
      {empty && !err && (
        <p className="muted">
          {needLogin ? <><Link href="/login?next=/reels">وارد شوید</Link> تا ریلز مداحانی که دنبال می‌کنید را ببینید.</> : tab === "followed" ? "ریلزی از دنبال‌شده‌ها نیست؛ مداحان را دنبال کنید." : tab === "foryou" ? "فعلاً ریلزی برای پیشنهاد نداریم؛ مداحان را دنبال کنید یا ریلزها را بپسندید." : "ریلزی برای نمایش وجود ندارد."}
        </p>
      )}
      <div className={`reels-stage ${cmOpen ? "cm-open" : ""}`} ref={stage}>
        <div className="reels" ref={root} role="feed" aria-label="ریلز">
          {items.map((r, i) => <ReelItem key={r.id} r={r} index={i} active={active} muted={muted || forced} forced={forced && !muted} root={root} onActive={setActive} onMute={setMuted} onBlocked={onBlocked} cmOpen={cmOpen} onComments={toggleCm} />)}
          {loading && items.length > 0 && <div className="reel skel" aria-hidden />}
        </div>
        <nav className="reels-nav" aria-label="ریلز قبلی و بعدی">
          <button aria-label="قبلی" disabled={active <= 0} onClick={() => go(-1)}><Icon name="chevup" size={24} /></button>
          <button aria-label="بعدی" disabled={active >= items.length - 1} onClick={() => go(1)}><Icon name="chevdown" size={24} /></button>
        </nav>
        {cmOpen && items[active] && <ReelComments reel={items[active]} onClose={closeCm} />}
      </div>
      <details className="kbd"><summary>میان‌برهای صفحه‌کلید</summary><ul><li><kbd>↑ / ↓</kbd>قبلی و بعدی</li><li><kbd>Space</kbd>پخش و توقف</li><li><kbd>M</kbd>صدا</li><li><kbd>دوبار ضربه</kbd>پسندیدن</li></ul></details>
    </>
  );
}
