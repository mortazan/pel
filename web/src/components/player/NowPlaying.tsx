"use client";

import { centerInBox } from "@/lib/scrollbox";
import Link from "@/components/Link";
import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { clientFetch, isAuthed } from "@/lib/client";
import { fmtDur } from "@/lib/format";
import { usePlayer } from "./context";
import Transport from "./Transport";
import Seek from "./Seek";
import Shortcuts from "./Shortcuts";
import SoundTab from "./SoundTab";
import MediaMenu from "../menu/MediaMenu";
import VolIcon from "./VolIcon";

type Line = { t: number; text: string };
type Mark = { id: number; position_sec: number; note: string; slug: string; title: string };
const RATES = [0.75, 1, 1.25, 1.5, 2];

function useNow(active: boolean) {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return n;
}

export default function NowPlaying() {
  const p = usePlayer();
  const [tab, setTab] = useState<"lyrics" | "queue" | "marks" | "sound">("lyrics");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [note, setNote] = useState<{ t: string; href?: string } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [synced, setSynced] = useState(false);
  const [size, setSize] = useState(22);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const lastUser = useRef(0);
  const slug = p.current?.slug;
  const now = useNow(p.sleep?.mode === "time");

  useEffect(() => {
    if (!p.expanded || !slug) return;
    setLines([]); setSynced(false);
    clientFetch<{ lines: Line[]; synced: boolean }>(`/media/${slug}/lyrics`).then((d) => { setLines(d?.lines ?? []); setSynced(!!d?.synced); });
  }, [p.expanded, slug]);

  const loadMarks = async () => {
    if (!isAuthed()) { setMarks([]); return; }
    const d = await clientFetch<{ bookmarks?: Mark[] }>("/me/library");
    setMarks((d?.bookmarks ?? []).filter((m) => m.slug === slug).sort((a, b) => a.position_sec - b.position_sec));
  };
  useEffect(() => { if (p.expanded && tab === "marks") loadMarks(); }, [p.expanded, tab, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setNote(null); }, [slug]);

  const needLogin = () => { if (isAuthed()) return false; window.location.href = "/login?next=" + encodeURIComponent(window.location.pathname); return true; };
  async function addMark() {
    if (needLogin() || !p.current) return;
    const r = await clientFetch("/me/bookmarks", { method: "POST", body: JSON.stringify({ media_id: p.current.id, position_sec: Math.floor(p.time), note: "" }) });
    setNote({ t: r ? `نشانه در ${fmtDur(p.time)} ذخیره شد.` : "ذخیره نشانه ناموفق بود." });
    if (r) loadMarks();
  }
  async function delMark(id: number) { await clientFetch(`/me/bookmarks/${id}`, { method: "DELETE" }); setMarks((m) => m.filter((x) => x.id !== id)); }
  async function copyLink() {
    const url = `${location.origin}/m/${p.current?.slug}?t=${Math.floor(p.time)}`;
    try { await navigator.clipboard.writeText(url); setNote({ t: `لینک از ${fmtDur(p.time)} کپی شد.` }); } catch { setNote({ t: "کپی لینک ممکن نشد." }); }
  }
  async function saveQueue() {
    if (needLogin()) return;
    const c = await clientFetch<{ id: number }>("/me/playlists", { method: "POST", body: JSON.stringify({ title: `صف پخش ${new Date().toLocaleDateString("fa-IR")}` }) });
    if (!c) { setNote({ t: "ساخت پلی‌لیست ناموفق بود." }); return; }
    const r = await clientFetch(`/me/playlists/${c.id}/items`, { method: "POST", body: JSON.stringify({ media_ids: p.queue.map((x) => x.id) }) });
    setNote(r ? { t: "صف به‌عنوان پلی‌لیست ذخیره شد.", href: `/playlists/${c.id}` } : { t: "افزودن آثار به پلی‌لیست ناموفق بود." });
  }

  useEffect(() => {
    const q = () => setTab("queue");
    window.addEventListener("p3-np-queue", q);
    return () => window.removeEventListener("p3-np-queue", q);
  }, []);

  useEffect(() => {
    if (!p.expanded) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") p.setExpanded(false); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; prevFocus?.focus?.(); };
  }, [p.expanded]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = synced ? lines.reduce((a, l, i) => (l.t >= 0 && l.t <= p.time ? i : a), -1) : -1;
  useEffect(() => {
    if (tab !== "lyrics" || active < 0 || Date.now() - lastUser.current < 4000) return;
    centerInBox(box.current, `[data-i="${active}"]`);
  }, [active, tab]);

  if (!p.expanded || !p.current) return null;
  const c = p.current;
  const sleepLeft = p.sleep?.mode === "time" ? Math.max(0, Math.round((p.sleep.at - now) / 1000)) : 0;

  return (
    <div className="np-sheet" role="dialog" aria-modal="true" aria-label="در حال پخش">
      <div className="np-bg" style={c.cover_url ? { backgroundImage: `url(${c.cover_url})` } : undefined} aria-hidden />
      <div className="np-in">
        <header className="np-h">
          <button ref={closeBtn} className="btn" aria-label="بستن" onClick={() => p.setExpanded(false)}><Icon name="chevdown" size={20} />بستن</button>
          <div className="seg" role="tablist">
            <button role="tab" aria-selected={tab === "lyrics"} className={tab === "lyrics" ? "on" : ""} onClick={() => setTab("lyrics")}>متن</button>
            <button role="tab" aria-selected={tab === "queue"} className={tab === "queue" ? "on" : ""} onClick={() => setTab("queue")}>صف پخش ({p.queue.length.toLocaleString("fa-IR")})</button>
            <button role="tab" aria-selected={tab === "marks"} className={tab === "marks" ? "on" : ""} onClick={() => setTab("marks")}>نشانه‌ها</button>
            <button role="tab" aria-selected={tab === "sound"} className={tab === "sound" ? "on" : ""} onClick={() => setTab("sound")}>صدا</button>
          </div>
        </header>

        <div className="np-body">
          <section className="np-art">
            <div className="np-cover" style={c.cover_url ? { backgroundImage: `url(${c.cover_url})` } : undefined} />
            <h2><Link href={`/m/${c.slug}`} onClick={() => p.setExpanded(false)}>{c.title}</Link></h2>
            <p className="muted">{c.artist?.slug ? <Link href={`/artists/${c.artist.slug}`} onClick={() => p.setExpanded(false)}>{c.artist.name}</Link> : c.artist?.name}</p>
            <Seek />
            <Transport big />
            {p.error && <div className="perr" role="alert">{p.error}{p.skipIn !== null && ` رفتن به اثر بعدی تا ${p.skipIn.toLocaleString("fa-IR")} ثانیه…`} <button onClick={p.retry}>تلاش دوباره</button>{p.skipIn !== null && <button onClick={p.cancelSkip}>لغو</button>}</div>}
            {p.upNext && <p className="muted np-next">بعدی: <button className="linkbtn" onClick={() => p.next()}>{p.upNext.title}</button></p>}

            <div className="np-opts">
              <div className="optrow" role="group" aria-label="نشانه و اشتراک">
                <button className="chip" onClick={addMark}>نشانه‌گذاری این لحظه</button>
                <button className="chip" onClick={copyLink}>کپی لینک از این لحظه</button>
                <MediaMenu card={c} startAt={Math.floor(p.time)} label="گزینه‌های بیشتر" className="chip" />
              </div>
              {note && <p role="status" className="muted">{note.t} {note.href && <Link href={note.href} onClick={() => p.setExpanded(false)}>مشاهده</Link>}</p>}
              <div className="optrow" role="group" aria-label="سرعت پخش">
                {RATES.map((r) => <button key={r} className={`chip ${p.rate === r ? "on" : ""}`} onClick={() => p.setRate(r)}>{r.toLocaleString("fa-IR")}×</button>)}
              </div>
              <div className="optrow" role="group" aria-label="تکرار بخش (A-B)">
                <button className={`chip ${p.loop.a !== null ? "on" : ""}`} onClick={p.setLoopA}>شروع بخش (A){p.loop.a !== null ? ` ${fmtDur(p.loop.a)}` : ""}</button>
                <button className={`chip ${p.loop.b !== null ? "on" : ""}`} disabled={p.loop.a === null} onClick={p.setLoopB}>پایان بخش (B){p.loop.b !== null ? ` ${fmtDur(p.loop.b)}` : ""}</button>
                {p.loop.a !== null && <button className="chip" onClick={p.clearLoop}>لغو تکرار</button>}
              </div>
              <div className="optrow" role="group" aria-label="تایمر خواب">
                <Icon name="moon" size={18} />
                {[15, 30, 60].map((m) => <button key={m} className="chip" onClick={() => p.setSleep(m)}>{m.toLocaleString("fa-IR")} دقیقه</button>)}
                <button className={`chip ${p.sleep?.mode === "end" ? "on" : ""}`} onClick={() => p.setSleep("end")}>پایان این اثر</button>
                {p.sleep && <button className="chip on" onClick={() => p.setSleep(0)}>{p.sleep.mode === "time" ? `لغو (${fmtDur(sleepLeft)})` : "لغو"}</button>}
              </div>
              <div className="optrow">
                <button aria-label={p.muted ? "صدا را وصل کن" : "قطع صدا"} onClick={p.toggleMute}><VolIcon volume={p.volume} muted={p.muted} size={20} /></button>
                <input className="vol wide" type="range" min={0} max={1} step={0.05} value={p.muted ? 0 : p.volume} aria-label="میزان صدا" onChange={(e) => p.setVolume(+e.target.value)} />
              </div>
            </div>
            <Shortcuts />
          </section>

          <section className="np-side">
            {tab === "lyrics" ? (
              <>
                <div className="np-lh">
                  <b>متن</b>
                  <span className="fs">
                    <button aria-label="کوچک‌تر" onClick={() => setSize((s) => Math.max(14, s - 2))}>−</button>
                    <button aria-label="بزرگ‌تر" onClick={() => setSize((s) => Math.min(40, s + 2))}>+</button>
                  </span>
                </div>
                <div ref={box} className="np-lyr" style={{ fontSize: size }} onWheel={() => (lastUser.current = Date.now())} onTouchMove={() => (lastUser.current = Date.now())}>
                  {lines.length === 0 && <p className="muted">برای این اثر متنی ثبت نشده است.</p>}
                  {lines.map((l, i) => (
                    <p key={i} data-i={i} className={i === active ? "on" : ""} onClick={() => l.t >= 0 && p.seek(l.t)}>{l.text}</p>
                  ))}
                </div>
              </>
            ) : tab === "sound" ? (
              <SoundTab />
            ) : tab === "marks" ? (
              <>
                <div className="np-lh"><b>نشانه‌های این اثر</b></div>
                {!isAuthed() && <p className="muted">برای ذخیره نشانه، وارد حساب خود شوید.</p>}
                {isAuthed() && marks.length === 0 && <p className="muted">هنوز نشانه‌ای ندارید. در لحظه دلخواه «نشانه‌گذاری این لحظه» را بزنید.</p>}
                <ul className="np-marks">
                  {marks.map((m) => (
                    <li key={m.id}>
                      <button className="q-main" onClick={() => p.seek(m.position_sec)}><b dir="ltr">{fmtDur(m.position_sec)}</b><span>{m.note || "نشانه"}</span></button>
                      <button className="linkbtn" aria-label="حذف نشانه" onClick={() => delMark(m.id)}>حذف</button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <div className="np-lh"><b>صف پخش</b><span className="row-btns">{p.queue.length > 1 && <button className="btn" onClick={saveQueue}>ذخیره به‌عنوان پلی‌لیست</button>}{p.queue.length > 1 && <button className="btn" onClick={p.clearQueue}>پاک کردن صف</button>}</span></div>
                <ol className="np-q">
                  {p.queue.map((q, i) => (
                    <li key={q.id} className={q.id === c.id ? "cur" : ""}>
                      <button className="q-main" onClick={() => p.playAt(i)} aria-label={`پخش ${q.title}`} aria-current={q.id === c.id}>
                        <span className="q-cv" style={q.cover_url ? { backgroundImage: `url(${q.cover_url})` } : undefined} />
                        <span className="q-t"><b>{q.title}</b><small>{q.artist?.name}</small></span>
                        <small className="muted">{q.duration_sec ? fmtDur(q.duration_sec) : ""}</small>
                      </button>
                      {q.id !== c.id && (
                        <span className="q-act">
                          <button aria-label="بالا" disabled={i === 0} onClick={() => p.move(i, -1)}><Icon name="chevup" size={18} /></button>
                          <button aria-label="پایین" disabled={i === p.queue.length - 1} onClick={() => p.move(i, 1)}><Icon name="chevdown" size={18} /></button>
                          <button aria-label="حذف از صف" onClick={() => p.removeAt(i)}><Icon name="trash" size={18} /></button>
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
