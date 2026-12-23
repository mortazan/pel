"use client";

import { useRouter, usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { clientFetch, isAuthed, refreshSession } from "@/lib/client";

type R = { avg: number; count: number; dist: number[]; mine: number };
const fa = (n: number | string) => Number(n).toLocaleString("fa-IR");
const LABEL = ["خیلی ضعیف", "ضعیف", "متوسط", "خوب", "عالی"];

export function Stars({ value, size = 18 }: { value: number; size?: number }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className="stars" style={{ fontSize: size }} role="img" aria-label={`${fa(value.toFixed(1))} از ۵`}>
      <span className="stars-bg">★★★★★</span>
      <span className="stars-fg" style={{ width: `${pct}%` }}>★★★★★</span>
    </span>
  );
}

export default function Rating({ slug }: { slug: string }) {
  const router = useRouter();
  const path = usePathname();
  const [r, setR] = useState<R | null>(null);
  const [hover, setHover] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    await refreshSession();
    const d = await clientFetch<R>(`/media/${slug}/rating`);
    if (d) setR(d);
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  async function rate(v: number) {
    if (!isAuthed()) { router.push(`/login?next=${encodeURIComponent(path)}`); return; }
    setBusy(true); setMsg("");
    const d = await clientFetch<R>(`/media/${slug}/rating`, { method: "POST", body: JSON.stringify({ value: v }) });
    setBusy(false);
    if (d) { setR(d); setMsg("امتیاز شما ثبت شد."); } else setMsg("ثبت امتیاز ناموفق بود؛ کمی بعد دوباره تلاش کنید.");
  }
  async function clear() {
    setBusy(true);
    const d = await clientFetch<R>(`/media/${slug}/rating`, { method: "DELETE" });
    setBusy(false);
    if (d) { setR(d); setMsg("امتیاز شما حذف شد."); }
  }

  // تا رسیدن داده هم همین ساختار با مقدار خالی نمایش داده می‌شود تا محتوای زیر آن جابه‌جا نشود
  const d0 = r ?? { avg: 0, count: 0, dist: [0, 0, 0, 0, 0], mine: 0 };
  const shown = hover || d0.mine;
  const max = Math.max(1, ...d0.dist);
  return (
    <section className="rating" aria-label="امتیاز" aria-busy={!r}>
      <div className="rt-sum">
        <b className="rt-avg">{d0.count ? fa(d0.avg.toFixed(1)) : "—"}</b>
        <div>
          <Stars value={d0.avg} size={20} />
          <small className="muted">{!r ? "در حال بارگذاری…" : d0.count ? `${fa(d0.count)} رأی` : "هنوز رأیی ثبت نشده"}</small>
        </div>
      </div>
      <div className="rt-mine">
        <span className="muted">{d0.mine ? "امتیاز شما:" : "به این اثر امتیاز بدهید:"}</span>
        <span className="rt-pick" role="radiogroup" aria-label="امتیاز شما" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((v) => (
            <button key={v} role="radio" aria-checked={d0.mine === v} aria-label={`${fa(v)} ستاره؛ ${LABEL[v - 1]}`} disabled={busy || !r}
              className={v <= shown ? "on" : ""} onMouseEnter={() => setHover(v)} onFocus={() => setHover(v)} onBlur={() => setHover(0)} onClick={() => rate(v)}>★</button>
          ))}
        </span>
        {shown > 0 && <small className="muted">{LABEL[shown - 1]}</small>}
        {d0.mine > 0 && <button className="linkbtn" onClick={clear} disabled={busy}>حذف امتیاز</button>}
      </div>
      <div className="rt-dist" aria-hidden>
          {[5, 4, 3, 2, 1].map((v) => (
            <div key={v}><span>{fa(v)}</span><i><b style={{ width: `${(d0.dist[v - 1] / max) * 100}%` }} /></i><small>{fa(d0.dist[v - 1])}</small></div>
          ))}
      </div>
      {msg && <small role="status" className="muted">{msg}</small>}
    </section>
  );
}
