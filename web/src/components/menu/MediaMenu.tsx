"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { usePlayer } from "@/components/PlayerProvider";
import { clientFetch, isAuthed, post } from "@/lib/client";
import { parseT } from "@/lib/time";
import { Card } from "@/lib/types";
import { keyOf, useWatchQueue, WQItem, wq } from "@/lib/watch-queue";

// منوی ⋯ برای هر اثر (کارت‌ها، صفحه اثر، ویدئو، ریلز و پخش‌کننده صوتی)
export type ReelCtx = { id: number; slug: string; video_url: string; liked: boolean; onLike: () => void };
type Props = { card: Card; reel?: ReelCtx; startAt?: number; label?: string; className?: string };
type St = { favorite: boolean; liked: boolean; later: boolean; feedback: number };
type View = "main" | "playlist" | "report" | "story";

const REASONS = ["محتوای نامناسب", "مشکل در پخش یا کیفیت", "متن یا شعر نادرست", "نقض حق نشر", "عنوان یا نام مداح اشتباه", "مورد دیگر"];
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const fa = (n: number) => Number(n).toLocaleString("fa-IR");

function MenuItem({ icon, text, hint, on, onClick, href, download, onNav }: { icon: string; text: string; hint?: string; on?: boolean; onClick?: () => void; href?: string; download?: boolean; onNav: () => void }) {
  const inner = (<><Icon name={icon} size={17} /><span><b>{text}</b>{hint && <small>{hint}</small>}</span>{on && <Icon name="check" size={16} />}</>);
  return href
    ? <a role="menuitem" className={`mm-i ${on ? "on" : ""}`} href={href} {...(download ? { download: "" } : {})} onClick={onNav}>{inner}</a>
    : <button role="menuitem" className={`mm-i ${on ? "on" : ""}`} onClick={onClick}>{inner}</button>;
}

export default function MediaMenu({ card, reel, startAt = 0, label, className = "" }: Props) {
  const router = useRouter();
  const player = usePlayer();
  const queued = useWatchQueue();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("main");
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight?: number } | null>(null);
  const [st, setSt] = useState<St>({ favorite: false, liked: false, later: false, feedback: 0 });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState<{ id: number; title: string }[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const [story, setStory] = useState({ start: mmss(startAt), end: mmss(startAt + 30), caption: "", lyrics: true, wave: true });
  const [job, setJob] = useState<{ id: number; status: string; url?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg((m) => (m === t ? "" : m)), 2800); };
  const close = useCallback(() => { setOpen(false); setView("main"); setMsg(""); btn.current?.focus(); }, []);
  const needLogin = () => {
    if (isAuthed()) return false;
    router.push("/login?next=" + encodeURIComponent(location.pathname + location.search));
    return true;
  };

  function toggleOpen() {
    if (open) { close(); return; }
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 320)) });
    setOpen(true);
  }

  // جای منو بر اساس بلندی واقعی آن: زیر دکمه، اگر جا نشد بالای آن، و هیچ‌وقت بیرون از صفحه یا پشت نوار پخش
  useLayoutEffect(() => {
    const el = pop.current, r = btn.current?.getBoundingClientRect();
    if (!open || !el || !r || window.innerWidth <= 760) return;
    const bar = document.querySelector(".gbar, .gpill, .bar")?.getBoundingClientRect();
    const floor = (bar ? Math.min(window.innerHeight, bar.top) : window.innerHeight) - 8;
    const room = Math.max(220, floor - 8);
    el.style.maxHeight = "none";
    const body = el.querySelector<HTMLElement>(".mm-list, .mm-p");
    const full = el.offsetHeight + (body ? body.scrollHeight - body.clientHeight : 0);
    const h = Math.min(full, room, 640);
    const top = r.bottom + 6 + h <= floor ? r.bottom + 6 : r.top - 6 - h >= 8 ? r.top - 6 - h : Math.max(8, floor - h);
    el.style.maxHeight = `${h}px`;
    setPos((p) => (p && (p.top !== top || p.maxHeight !== h) ? { ...p, top, maxHeight: h } : p));
  }, [open, view, lists.length, job?.status]);

  // وضعیت اثر برای کاربر (علاقه‌مندی، لایک، بازخورد، بعداً)
  useEffect(() => {
    if (!open || !isAuthed()) return;
    clientFetch<St>(`/me/media-state/${card.id}`).then((d) => { if (d) setSt(d); });
  }, [open, card.id]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close(); return; }
      if (e.key === "Tab" && pop.current) {
        const f = [...pop.current.querySelectorAll<HTMLElement>("button:not([disabled]),input,textarea,select,a[href]")];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    const sc = (e: Event) => { if (!pop.current?.contains(e.target as Node) && window.innerWidth > 760) close(); };
    window.addEventListener("keydown", k, true);
    window.addEventListener("scroll", sc, true);
    setTimeout(() => pop.current?.querySelector<HTMLElement>("button")?.focus(), 30);
    return () => { window.removeEventListener("keydown", k, true); window.removeEventListener("scroll", sc, true); };
  }, [open, close]);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  // ---------- کنش‌ها ----------
  const isAudio = card.kind === "audio";
  const play = () => { close(); if (isAudio) player.play(card, [card]); else router.push(`/m/${card.slug}?autoplay=1`); };
  const queue = () => { player.enqueue(card, false); say("به صف پخش اضافه شد."); };
  // صف تماشا: ویدئوها و ریلزها (صف پخش صوتی جداست)
  const wqItem: WQItem = reel
    ? { k: "r", id: reel.id, slug: reel.slug, title: card.title, cover: card.cover_url, artist: card.artist?.name }
    : { k: "v", id: card.id, slug: card.slug, title: card.title, cover: card.cover_url, artist: card.artist?.name };
  const inWatchQueue = queued.some((x) => keyOf(x) === keyOf(wqItem));
  const toggleWatchQueue = () => {
    if (inWatchQueue) { wq.remove(keyOf(wqItem)); say("از صف تماشا حذف شد."); }
    else { wq.add(wqItem); say(`به صف تماشا اضافه شد (${fa(wq.get().length)} مورد).`); }
  };
  const watchNext = () => { wq.add(wqItem, true); say("بعد از این، پخش می‌شود."); };
  async function favorite() {
    if (needLogin()) return;
    const on = st.favorite;
    const r = await clientFetch(`/favorites/${card.id}`, { method: on ? "DELETE" : "POST" });
    if (r) { setSt({ ...st, favorite: !on }); say(on ? "از علاقه‌مندی‌ها حذف شد." : "به علاقه‌مندی‌ها اضافه شد."); }
  }
  async function feedback(v: 1 | -1) {
    if (needLogin()) return;
    const next = st.feedback === v ? 0 : v;
    const r = await clientFetch(`/me/feedback/${card.id}`, { method: "PUT", body: JSON.stringify({ value: next }) });
    if (r) { setSt({ ...st, feedback: next }); window.dispatchEvent(new CustomEvent("p3-feedback", { detail: { id: card.id, value: next } })); say(next === 1 ? "ثبت شد؛ موارد مشابه بیشتر پیشنهاد می‌شود." : next === -1 ? "ثبت شد؛ این اثر دیگر در خوراک و ریلز شما نمی‌آید." : "بازخورد برداشته شد."); }
  }
  async function like() {
    if (reel) { reel.onLike(); return; }
    if (needLogin()) return;
    const r = await clientFetch<{ liked: boolean }>(`/like/media/${card.id}`, { method: "POST" });
    if (r) { setSt({ ...st, liked: r.liked }); say(r.liked ? "پسندیده شد." : "پسند برداشته شد."); }
  }
  async function later() {
    if (needLogin()) return;
    const on = st.later;
    const r = await clientFetch(`/me/later/${card.id}`, { method: on ? "DELETE" : "POST" });
    if (r) { setSt({ ...st, later: !on }); say(on ? "از «بعداً» حذف شد." : "برای مشاهده بعد ذخیره شد."); }
  }
  async function share() {
    const url = `${location.origin}${reel ? `/reels/${reel.slug}` : `/m/${card.slug}`}`;
    try {
      if (navigator.share) await navigator.share({ title: card.title, url });
      else { await navigator.clipboard.writeText(url); say("لینک کپی شد."); }
    } catch {}
  }
  async function openPlaylists() {
    if (needLogin()) return;
    const lib = await clientFetch<{ playlists?: { id: number; title: string }[] }>("/me/library");
    setLists(lib?.playlists ?? []);
    setView("playlist");
  }
  async function addTo(pl: number) {
    const r = await post(`/me/playlists/${pl}/items`, { media_ids: [card.id] });
    say(r ? "به پلی‌لیست اضافه شد." : "افزودن ناموفق بود.");
  }
  async function createList() {
    const r = await clientFetch<{ id: number }>("/me/playlists", { method: "POST", body: JSON.stringify({ title: newTitle.trim() }) });
    if (r?.id) { await addTo(r.id); setLists([{ id: r.id, title: newTitle.trim() }, ...lists]); setNewTitle(""); }
  }
  async function sendReport() {
    if (needLogin() || !reason) return;
    setBusy(true);
    const text = detail.trim() ? `${reason} — ${detail.trim()}` : reason;
    const r = await clientFetch("/report", { method: "POST", body: JSON.stringify({ target_type: reel ? "reel" : "media", target_id: reel ? reel.id : card.id, reason: text }) });
    setBusy(false);
    if (r) { say("گزارش شما ثبت شد؛ سپاس."); setView("main"); setReason(""); setDetail(""); } else say("ثبت گزارش ناموفق بود.");
  }
  const s0 = parseT(story.start), s1 = parseT(story.end), len = s1 - s0;
  const maxEnd = card.duration_sec && card.duration_sec > 0 ? card.duration_sec + 1 : Infinity;
  const storyOk = len >= 1 && len <= 60 && s0 >= 0 && s1 <= maxEnd;
  async function makeStory() {
    if (needLogin() || !storyOk) return;
    setBusy(true);
    const r = await clientFetch<{ id: number }>("/me/clips", { method: "POST", body: JSON.stringify({ slug: card.slug, kind: "story", start_sec: s0, end_sec: s1, lyrics: story.lyrics, waveform: isAudio && story.wave, caption: story.caption }) });
    setBusy(false);
    if (!r?.id) { say("ساخت استوری ممکن نشد (سقف ساعتی یا بازه نامعتبر)."); return; }
    setJob({ id: r.id, status: "queued" });
    timer.current = setInterval(async () => {
      const j = await clientFetch<{ status: string; url?: string }>(`/me/clips/${r.id}`);
      if (!j) return;
      setJob({ id: r.id, status: j.status, url: j.url });
      if (j.status === "done" || j.status === "failed") { if (timer.current) clearInterval(timer.current); }
    }, 2500);
  }

  const liked = reel ? reel.liked : st.liked;
  const sheet = open && typeof document !== "undefined" && createPortal(
    <>
      <div className="mm-back" onClick={close} aria-hidden />
      <div ref={pop} className="mm-pop" role="menu" aria-label={`گزینه‌های ${card.title}`} style={pos ? { top: pos.top, left: pos.left, maxHeight: pos.maxHeight } : undefined}>
        <div className="mm-h">
          {view !== "main" && <button className="linkbtn" onClick={() => setView("main")} aria-label="بازگشت">‹</button>}
          <b title={card.title}>{card.title}</b>
          <button className="linkbtn" onClick={close} aria-label="بستن"><Icon name="close" size={18} /></button>
        </div>

        {view === "main" && (
          <div className="mm-list">
            <MenuItem onNav={close} icon="play" text="پخش" onClick={play} />
            {isAudio && !reel && <MenuItem onNav={close} icon="queue" text="افزودن به صف" onClick={queue} />}
            {!isAudio && !reel && <MenuItem onNav={close} icon="queue" text={inWatchQueue ? "حذف از صف تماشا" : "افزودن به صف تماشا"} hint="ویدئوها پشت‌سرهم پخش می‌شوند" on={inWatchQueue} onClick={toggleWatchQueue} />}
            {!isAudio && !reel && !inWatchQueue && <MenuItem onNav={close} icon="next" text="پخش به‌عنوان بعدی" onClick={watchNext} />}
            {reel && <MenuItem onNav={close} icon="queue" text={inWatchQueue ? "حذف ریلز از صف تماشا" : "افزودن ریلز به صف تماشا"} hint="ریلزهای صف بعد از این ریلز می‌آیند" on={inWatchQueue} onClick={toggleWatchQueue} />}
            {reel && isAudio && <MenuItem onNav={close} icon="audio" text="افزودن اثر صوتی به صف پخش" onClick={queue} />}
            <MenuItem onNav={close} icon="lib" text="افزودن به پلی‌لیست" onClick={openPlaylists} />
            <MenuItem onNav={close} icon="heart" text={st.favorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"} on={st.favorite} onClick={favorite} />
            <MenuItem onNav={close} icon="thumbup" text="این محتوا را دوست دارم" hint="موارد مشابه بیشتر پیشنهاد می‌شود" on={st.feedback === 1} onClick={() => feedback(1)} />
            <MenuItem onNav={close} icon="thumbdown" text="این محتوا را دوست ندارم" hint="از خوراک و ریلز شما حذف می‌شود" on={st.feedback === -1} onClick={() => feedback(-1)} />
            <MenuItem onNav={close} icon="heart" text={liked ? "برداشتن لایک" : "لایک"} on={liked} onClick={like} />
            <MenuItem onNav={close} icon="flag" text="گزارش مشکل" onClick={() => (needLogin() ? undefined : setView("report"))} />
            <MenuItem onNav={close} icon="share" text="ارسال" onClick={share} />
            {isAudio && !reel && <MenuItem onNav={close} icon="dl" text="دانلود" href={`/api/media/${card.slug}/download`} />}
            {reel && <MenuItem onNav={close} icon="dl" text="دانلود ریلز" href={reel.video_url} download />}
            <MenuItem onNav={close} icon="bookmark" text={st.later ? "حذف از «مشاهده بعد»" : "ذخیره برای مشاهده بعد"} on={st.later} onClick={later} />
            <MenuItem onNav={close} icon="comment" text="دیدگاه‌ها" href={`/m/${card.slug}#comments`} />
            <MenuItem onNav={close} icon="story" text="ساخت استوری" onClick={() => (needLogin() ? undefined : setView("story"))} />
          </div>
        )}

        {view === "playlist" && (
          <div className="mm-list">
            {lists.length === 0 && <p className="muted mm-p">هنوز پلی‌لیستی ندارید؛ یکی بسازید.</p>}
            {lists.map((l) => <MenuItem onNav={close} key={l.id} icon="lib" text={l.title} onClick={() => addTo(l.id)} />)}
            <div className="inline mm-p">
              <input placeholder="پلی‌لیست جدید…" value={newTitle} maxLength={80} onChange={(e) => setNewTitle(e.target.value)} aria-label="نام پلی‌لیست جدید" />
              <button className="btn pri" disabled={!newTitle.trim()} onClick={createList}>ساخت و افزودن</button>
            </div>
          </div>
        )}

        {view === "report" && (
          <div className="mm-p mm-form">
            <b>مشکل چیست؟</b>
            <div role="radiogroup" aria-label="دلیل گزارش" className="mm-reasons">
              {REASONS.map((r) => <button key={r} role="radio" aria-checked={reason === r} className={`chip ${reason === r ? "on" : ""}`} onClick={() => setReason(r)}>{r}</button>)}
            </div>
            <textarea rows={3} maxLength={250} placeholder="توضیح بیشتر (اختیاری)" value={detail} onChange={(e) => setDetail(e.target.value)} aria-label="توضیح" />
            <button className="btn pri" disabled={!reason || busy} onClick={sendReport}>ارسال گزارش</button>
          </div>
        )}

        {view === "story" && (
          <div className="mm-p mm-form">
            <b>ساخت استوری (حداکثر ۶۰ ثانیه، قاب عمودی)</b>
            <div className="grid2">
              <label className="fld"><span>شروع (ثانیه یا mm:ss)</span><input dir="ltr" value={story.start} onChange={(e) => setStory({ ...story, start: e.target.value })} /></label>
              <label className="fld"><span>پایان</span><input dir="ltr" value={story.end} onChange={(e) => setStory({ ...story, end: e.target.value })} /></label>
            </div>
            <small className={storyOk ? "muted" : ""} style={storyOk ? undefined : { color: "#ff8a8d" }}>مدت: {len > 0 ? fa(Math.round(len)) : "—"} ثانیه{card.duration_sec ? ` · مدت اثر ${mmss(card.duration_sec)}` : ""}</small>
            <label className="chk"><input type="checkbox" checked={story.lyrics} onChange={(e) => setStory({ ...story, lyrics: e.target.checked })} /> متن همگام روی تصویر (در صورت وجود)</label>
            {isAudio && <label className="chk"><input type="checkbox" checked={story.wave} onChange={(e) => setStory({ ...story, wave: e.target.checked })} /> موج صوتی</label>}
            <button className="btn pri" disabled={!storyOk || busy || (!!job && job.status !== "done" && job.status !== "failed")} onClick={makeStory}>ساخت استوری</button>
            {job && (
              <p role="status" className="muted">
                {job.status === "queued" ? "در صف…" : job.status === "processing" ? "در حال ساخت…" : job.status === "failed" ? "ساخت ناموفق بود." : "آماده شد."}
                {job.status === "done" && job.url && <> <a className="btn pri" href={job.url} download>دانلود استوری</a></>}
              </p>
            )}
          </div>
        )}
        {msg && <div className="mm-msg" role="status">{msg}</div>}
      </div>
    </>,
    document.body,
  );

  return (
    <>
      <button ref={btn} className={`mm-btn ${className}`} aria-label={`گزینه‌های بیشتر برای ${card.title}`} aria-haspopup="menu" aria-expanded={open} onClick={toggleOpen}>
        <Icon name="dots" size={20} />{label && <span>{label}</span>}
      </button>
      {sheet}
    </>
  );
}
