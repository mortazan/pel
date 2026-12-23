"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { aGet } from "@/lib/admin";
import Icon from "@/components/Icon";
import VisitChart, { Pt } from "./VisitChart";

export type Visits = {
  days: number; today: string; series: Pt[];
  summary: Record<string, number>;
  pages: { path: string; views: number }[];
  sources: { source: string; views: number }[];
  media: { id: number; slug: string; title: string; kind: string; cover_url?: string; artist?: string; plays: number; views: number }[];
  kinds: { kind: string; plays: number }[];
};

const fa = (n: number) => Math.round(Number(n || 0)).toLocaleString("fa-IR");
const SRC: Record<string, [string, string]> = {
  direct: ["ورود مستقیم", "link"], search: ["موتورهای جست‌وجو", "search"], telegram: ["تلگرام", "send"],
  instagram: ["اینستاگرام", "image"], messenger: ["پیام‌رسان‌ها", "comment"],
};
const pageName = (p: string) => {
  if (p === "/") return "صفحه اصلی";
  if (p.startsWith("/m/")) return `اثر: ${decodeURIComponent(p.slice(3))}`;
  if (p.startsWith("/playlists")) return `لیست پخش ${p.slice(11)}`;
  if (p.startsWith("/search")) return "جست‌وجو";
  if (p.startsWith("/browse/audio")) return "صوت‌ها";
  if (p.startsWith("/browse/video")) return "ویدئوها";
  return decodeURIComponent(p);
};

export function useVisits(days: number) {
  const [d, setD] = useState<Visits | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    setErr(false);
    aGet<Visits>(`/stats/visits?days=${days}`).then((v) => { if (!alive) return; if (v) setD(v); else setErr(true); });
    return () => { alive = false; };
  }, [days]);
  return { d, err };
}

export function trend(a: number, b: number) {
  if (!b) return null;
  const p = ((a - b) / b) * 100;
  return { up: p >= 0, txt: `${p >= 0 ? "+" : "−"}${Math.abs(p).toLocaleString("fa-IR", { maximumFractionDigits: 0 })}٪` };
}

function Bars({ rows, total }: { rows: { label: string; v: number; icon?: string; href?: string }[]; total: number }) {
  if (!rows.length) return <p className="muted">هنوز داده‌ای ثبت نشده.</p>;
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <ul className="hbars">
      {rows.map((r, i) => {
        const body = (
          <>
            <span className="hb-l">{r.icon && <Icon name={r.icon} size={14} />}<span>{r.label}</span></span>
            <span className="hb-v">{fa(r.v)}<small>{total ? ` · ${((r.v / total) * 100).toLocaleString("fa-IR", { maximumFractionDigits: 0 })}٪` : ""}</small></span>
            <i style={{ width: `${(r.v / max) * 100}%` }} />
          </>
        );
        return <li key={i}>{r.href ? <Link href={r.href} target="_blank">{body}</Link> : <div>{body}</div>}</li>;
      })}
    </ul>
  );
}

export default function VisitStats() {
  const [days, setDays] = useState(30);
  const { d, err } = useVisits(days);
  if (err) return <div className="panel"><p className="muted">آمار بازدید در دسترس نیست.</p></div>;
  if (!d) return <div className="panel"><p className="muted">در حال بارگذاری آمار…</p></div>;
  const s = d.summary;
  const pvT = trend(s.pv_today, s.pv_yesterday), uvT = trend(s.uv_today, s.uv_yesterday);
  const dev = (s.mobile || 0) + (s.desktop || 0);
  const mob = dev ? Math.round((s.mobile / dev) * 100) : 0;
  const srcTotal = d.sources.reduce((a, b) => a + b.views, 0);
  const pageTotal = d.pages.reduce((a, b) => a + b.views, 0);
  const kindTotal = d.kinds.reduce((a, b) => a + b.plays, 0);
  const avg = d.series.length ? s.pv_range / d.series.length : 0;
  const tiles: { icon: string; tone: string; label: string; v: number; sub?: string; t?: ReturnType<typeof trend> }[] = [
    { icon: "eye", tone: "t-gold", label: "بازدید امروز", v: s.pv_today, sub: `دیروز ${fa(s.pv_yesterday)}`, t: pvT },
    { icon: "users", tone: "t-blue", label: "بازدیدکننده امروز", v: s.uv_today, sub: `دیروز ${fa(s.uv_yesterday)}`, t: uvT },
    { icon: "play", tone: "t-green", label: "پخش امروز", v: s.plays_today },
    { icon: "chart", tone: "t-violet", label: `بازدید ${fa(d.series.length)} روز`, v: s.pv_range, sub: `میانگین روزانه ${fa(avg)}` },
    { icon: "user", tone: "t-rose", label: `بازدیدکننده ${fa(d.series.length)} روز`, v: s.uv_range },
    { icon: "fire", tone: "t-amber", label: "مجموع بازدید آثار", v: s.views_all },
  ];
  return (
    <>
      <section className="panel vs-head">
        <div className="panel-h">
          <h2><Icon name="chart" size={18} />آمار دقیق بازدید</h2>
          <div className="seg" role="radiogroup" aria-label="بازه">
            {[7, 30, 90].map((n) => <button key={n} type="button" role="radio" aria-checked={days === n} className={days === n ? "on" : ""} onClick={() => setDays(n)}>{fa(n)} روز</button>)}
          </div>
        </div>
        <div className="tiles">
          {tiles.map((t) => (
            <div key={t.label} className={`tile ${t.tone}`}>
              <span className="tile-ic"><Icon name={t.icon} size={20} /></span>
              <div className="tile-t"><small>{t.label}</small><b>{fa(t.v)}</b>{(t.sub || t.t) && <em>{t.t && <span className={t.t.up ? "up" : "down"}>{t.t.txt}</span>}{t.sub}</em>}</div>
            </div>
          ))}
        </div>
        <VisitChart data={d.series} />
      </section>
      <div className="vs-grid">
        <section className="panel">
          <div className="panel-h"><h2><Icon name="doc" size={17} />پربازدیدترین صفحه‌ها</h2></div>
          <Bars total={pageTotal} rows={d.pages.slice(0, 10).map((p) => ({ label: pageName(p.path), v: p.views, href: p.path }))} />
        </section>
        <section className="panel">
          <div className="panel-h"><h2><Icon name="globe" size={17} />منابع ورود</h2></div>
          <Bars total={srcTotal} rows={d.sources.slice(0, 8).map((x) => ({ label: SRC[x.source]?.[0] ?? x.source, icon: SRC[x.source]?.[1] ?? "globe", v: x.views }))} />
        </section>
        <section className="panel">
          <div className="panel-h"><h2><Icon name="phone" size={17} />دستگاه‌ها و نوع پخش</h2></div>
          <div className="donut-row">
            <div className="donut" style={{ ["--p" as string]: mob }} aria-label={`موبایل ${mob}٪`}><b>{fa(mob)}٪</b><small>موبایل</small></div>
            <ul className="legend">
              <li><i className="c1" /><Icon name="phone" size={14} />موبایل<b>{fa(s.mobile)}</b></li>
              <li><i className="c2" /><Icon name="desktop" size={14} />دسکتاپ<b>{fa(s.desktop)}</b></li>
            </ul>
          </div>
          <Bars total={kindTotal} rows={d.kinds.map((k) => ({ label: k.kind === "audio" ? "پخش صوت" : "پخش ویدئو", icon: k.kind === "audio" ? "audio" : "video", v: k.plays }))} />
        </section>
        <section className="panel">
          <div className="panel-h"><h2><Icon name="fire" size={17} />پرپخش‌ترین آثار این بازه</h2></div>
          {!d.media.length ? <p className="muted">هنوز پخشی ثبت نشده.</p> : (
            <ol className="vs-media">
              {d.media.slice(0, 10).map((m, i) => (
                <li key={m.id}>
                  <b className="n">{fa(i + 1)}</b>
                  <span className={`th ${m.kind === "audio" ? "sq" : ""}`} style={m.cover_url ? { backgroundImage: `url(${m.cover_url})` } : undefined} />
                  <span className="t"><Link href={`/admin/media/${m.id}`}>{m.title}</Link><small>{m.artist} · {fa(m.views)} بازدید کل</small></span>
                  <span className="p"><Icon name="play" size={11} />{fa(m.plays)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
