"use client";

import Link from "@/components/Link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { AutoMore, CardGrid } from "@/components/MediaGrid";
import MediaCard from "@/components/MediaCard";
import { clientFetch, isAuthed, refreshSession } from "@/lib/client";
import { Card, normCard } from "@/lib/types";
import { setLearnLocal } from "@/lib/privacy";

type RStrip = { id: number; slug: string; caption: string; cover_url: string; media_id: number; media_title: string; artist: string; duration_sec: number; reason?: string };

type Rec = Card & { reason: string };
type Resp = { personalized: boolean; items: any[]; next_offset: number | null };
type Kind = "" | "audio" | "video";
const TABS: { k: Kind; label: string }[] = [{ k: "", label: "همه" }, { k: "audio", label: "صوتی" }, { k: "video", label: "ویدئویی" }];

export default function ForYouPage() {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("");
  const [items, setItems] = useState<Rec[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [personalized, setPers] = useState(true);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [liked, setLiked] = useState<Set<number>>(new Set());
  const [toast, setToast] = useState("");
  const [reels, setReels] = useState<RStrip[]>([]);
  const [learning, setLearning] = useState(true);
  const seq = useRef(0);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? "" : x)), 2600); };

  const load = useCallback(async (k: Kind, off: number, refresh = false) => {
    const my = ++seq.current;
    setLoading(true); setFailed(false);
    const d = await clientFetch<Resp>(`/recommendations?kind=${k}&offset=${off}&limit=24${refresh ? "&refresh=1" : ""}`);
    if (my !== seq.current) return;
    setLoading(false);
    if (!d) { setFailed(true); return; }
    const got: Rec[] = (d.items ?? []).map((x) => ({ ...normCard(x), reason: x.reason || "" }));
    setPers(d.personalized);
    setNext(d.next_offset ?? null);
    setItems((cur) => {
      if (off === 0) return got;
      const have = new Set(cur.map((c) => c.id));
      return [...cur, ...got.filter((c) => !have.has(c.id))];
    });
  }, []);

  useEffect(() => {
    refreshSession().then((ok) => {
      setAuthed(ok);
      if (ok) clientFetch<{ learn_activity: boolean }>("/me/privacy").then((d) => { if (d) { setLearning(d.learn_activity); setLearnLocal(d.learn_activity); } });
    });
  }, []);
  useEffect(() => { load(kind, 0); }, [kind, load]);
  useEffect(() => {
    clientFetch<{ items: RStrip[] }>("/reels?tab=foryou").then((d) => setReels((d?.items ?? []).slice(0, 10)));
  }, []);

  // «دوست ندارم» از منوی ⋯ هم باید کارت را از همین فهرست بردارد
  useEffect(() => {
    const h = (e: Event) => {
      const { id, value } = (e as CustomEvent<{ id: number; value: number }>).detail;
      if (value === -1) { setItems((cur) => cur.filter((c) => c.id !== id)); setReels((cur) => cur.filter((x) => x.media_id !== id)); }
      if (value === 1) setLiked((s) => new Set(s).add(id));
    };
    window.addEventListener("p3-feedback", h);
    return () => window.removeEventListener("p3-feedback", h);
  }, []);

  async function feedback(c: Rec, v: 1 | -1) {
    if (!isAuthed()) { router.push("/login?next=/for-you"); return; }
    const r = await clientFetch(`/me/feedback/${c.id}`, { method: "PUT", body: JSON.stringify({ value: v }) });
    if (!r) { say("ثبت نشد؛ دوباره تلاش کنید."); return; }
    if (v === -1) { setItems((cur) => cur.filter((x) => x.id !== c.id)); say("حذف شد؛ موارد مشابه کمتر پیشنهاد می‌شود."); }
    else { setLiked((s) => new Set(s).add(c.id)); say("ثبت شد؛ موارد مشابه بیشتر پیشنهاد می‌شود."); }
  }

  return (
    <>
      <div className="sec">
        <h1>پیشنهاد برای شما</h1>
        {authed && <button className="btn" disabled={loading} onClick={() => load(kind, 0, true)}>پیشنهادهای تازه</button>}
      </div>
      <p className="muted">
        {personalized
          ? "بر پایه‌ی آنچه پسندیده، دنبال کرده و شنیده‌اید. با «بیشتر» و «کمتر» می‌توانید پیشنهادها را دقیق‌تر کنید."
          : authed
            ? "هنوز نشانه‌ی کافی نداریم؛ فعلاً پرطرفدارها را می‌بینید. با دنبال کردن مداحان و زدن «دوست دارم» پیشنهادها شخصی می‌شود."
            : <>برای پیشنهاد شخصی <Link href="/login?next=/for-you">وارد شوید</Link>؛ فعلاً پرطرفدارها را می‌بینید.</>}
      </p>
      {authed && (
        <p className="muted" style={{ fontSize: 13 }}>
          {learning ? "یادگیری از تماشا و شنیدن شما روشن است." : "یادگیری از تماشا و شنیدن شما خاموش است."}{" "}
          <Link href="/library?tab=settings">تنظیمات</Link>
        </p>
      )}
      <div className="chips" role="group" aria-label="نوع محتوا">
        {TABS.map((t) => <button key={t.k} className={`chip ${kind === t.k ? "on" : ""}`} aria-pressed={kind === t.k} onClick={() => setKind(t.k)}>{t.label}</button>)}
      </div>

      {kind !== "audio" && reels.length > 0 && (
        <section aria-label="ریلزهای پیشنهادی">
          <div className="sec"><h2>ریلزهای پیشنهادی</h2><Link href="/reels?t=foryou">مشاهده همه ‹</Link></div>
          <div className="rstrip">
            {reels.map((x) => (
              <Link key={x.id} href={`/reels/${x.slug}?t=foryou`} aria-label={x.caption || x.media_title}>
                <span className="rth" style={x.cover_url ? { backgroundImage: `url(${x.cover_url})` } : undefined}><i>{Math.round(x.duration_sec)} ثانیه</i></span>
                <b>{x.caption || x.media_title}</b>
                <small>{x.reason || x.artist}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      {failed && <p role="alert" className="muted">دریافت پیشنهادها ممکن نشد. <button className="linkbtn" onClick={() => load(kind, 0)}>تلاش دوباره</button></p>}
      {!failed && !loading && items.length === 0 && <p className="muted">فعلاً پیشنهادی نداریم. چند اثر را بپسندید یا مداحان را دنبال کنید.</p>}

      <CardGrid busy={loading}>
        {items.map((c) => (
          <div className="rec" key={c.id}>
            <MediaCard c={c} list={items} />
            {c.reason && <p className="rec-why">{c.reason}</p>}
            <div className="rec-fb">
              <button aria-pressed={liked.has(c.id)} onClick={() => feedback(c, 1)}><Icon name="thumbup" size={16} />{liked.has(c.id) ? "ثبت شد" : "بیشتر"}</button>
              <button onClick={() => feedback(c, -1)}><Icon name="thumbdown" size={16} />کمتر</button>
            </div>
          </div>
        ))}
      </CardGrid>
      {loading && <p className="muted" role="status">در حال بارگذاری…</p>}
      <AutoMore active={next !== null && !failed} busy={loading} onMore={() => next !== null && load(kind, next)} />
      {toast && <div className="mm-msg rec-toast" role="status">{toast}</div>}
    </>
  );
}
