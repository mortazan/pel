"use client";

import { useEffect, useMemo, useState } from "react";
import { clientFetch } from "@/lib/client";
import {
  addDays, col, faNum, FA_MONTHS, firstOfPersianMonth, HIJRI_MONTHS, iso, monthDays, nextMonth, parts, prevMonth, todayLocal, WEEKDAYS,
} from "@/lib/calendar";

type Ev = { id: number; title: string; occasion?: string; event_date: string; hijri_label?: string; shamsi_label?: string; description?: string };
type City = { name: string; lat: number; lon: number };
const PRAYERS: [string, string][] = [["Fajr", "اذان صبح"], ["Sunrise", "طلوع آفتاب"], ["Dhuhr", "اذان ظهر"], ["Sunset", "غروب آفتاب"], ["Maghrib", "اذان مغرب"], ["Midnight", "نیمه‌شب شرعی"]];

function Prayer() {
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState(0);
  const [t, setT] = useState<Record<string, string> | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    clientFetch<City[]>("/prayer/cities").then((d) => {
      setCities(d ?? []);
      const saved = Number(localStorage.getItem("p3_city") ?? 0);
      if (d && saved < d.length) setCity(saved);
    });
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const c = cities[city];
    if (!c) return;
    setT(null); setErr("");
    clientFetch<{ timings: Record<string, string> }>(`/prayer?lat=${c.lat}&lon=${c.lon}`).then((d) => {
      if (d?.timings) setT(d.timings); else setErr("دریافت اوقات شرعی ممکن نشد.");
    });
  }, [cities, city]);

  const hm = (s?: string) => { const m = s?.match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  // برای شهرهای ایران ساعت تهران ملاک است
  const tehran = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }).format(now);
  const nowMin = +tehran.slice(0, 2) * 60 + +tehran.slice(3, 5);
  const next = t ? PRAYERS.map(([k, l]) => ({ k, l, m: hm(t[k]) })).find((x) => x.m !== null && x.m > nowMin) : null;
  const left = next?.m != null ? next.m - nowMin : null;

  return (
    <section className="panel">
      <div className="panel-h">
        <h2>اوقات شرعی</h2>
        <select value={city} aria-label="شهر" onChange={(e) => { setCity(+e.target.value); localStorage.setItem("p3_city", e.target.value); }}>
          {cities.map((c, i) => <option key={c.name} value={i}>{c.name}</option>)}
        </select>
      </div>
      {err && <p role="alert" style={{ color: "#ff8a8d" }}>{err}</p>}
      {!t && !err && <p className="muted">در حال بارگذاری…</p>}
      {t && (
        <>
          {next && left !== null && <p>{next.l} تا <b>{faNum(Math.floor(left / 60))}</b> ساعت و <b>{faNum(left % 60)}</b> دقیقه دیگر</p>}
          <div className="stats">
            {PRAYERS.map(([k, l]) => (
              <div key={k} className={`stat ${next?.k === k ? "warn" : ""}`}><b dir="ltr">{(t[k] ?? "").slice(0, 5).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d])}</b><span>{l}</span></div>
            ))}
          </div>
          <small className="muted">محاسبه بر اساس روش مؤسسه ژئوفیزیک دانشگاه تهران و نیمه‌شب شرعی جعفری. برای اوقات رسمی به منبع مرجع خود هم مراجعه کنید.</small>
        </>
      )}
    </section>
  );
}

export default function CalendarPage() {
  const today = useMemo(() => todayLocal(), []);
  const tp = parts(today, "persian");
  const [ym, setYm] = useState<[number, number]>([tp.y, tp.m]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [sel, setSel] = useState<string>(iso(today));
  const days = useMemo(() => monthDays(ym[0], ym[1]), [ym]);

  useEffect(() => {
    const from = iso(days[0]), to = iso(days[days.length - 1]);
    clientFetch<Ev[]>(`/events?from=${from}&to=${to}`).then((d) => setEvents(d ?? []));
  }, [days]);

  const byDay = useMemo(() => {
    const m: Record<string, Ev[]> = {};
    for (const e of events) (m[e.event_date.slice(0, 10)] ??= []).push(e);
    return m;
  }, [events]);

  const pad = col(days[0]);
  const hijriSpan = (() => {
    const a = parts(days[0], "islamic-umalqura"), b = parts(days[days.length - 1], "islamic-umalqura");
    return a.m === b.m ? HIJRI_MONTHS[a.m - 1] : `${HIJRI_MONTHS[a.m - 1]} و ${HIJRI_MONTHS[b.m - 1]}`;
  })();
  const gregSpan = (() => {
    const f = new Intl.DateTimeFormat("fa-IR", { month: "long", year: "numeric", timeZone: "UTC", calendar: "gregory" });
    const a = f.format(days[0]), b = f.format(days[days.length - 1]);
    return a === b ? a : `${a} و ${b}`;
  })();

  const selDate = days.find((d) => iso(d) === sel) ?? days[0];
  const sp = parts(selDate, "persian"), sh = parts(selDate, "islamic-umalqura");
  const selEvents = byDay[iso(selDate)] ?? [];
  const upcoming = events.filter((e) => e.event_date.slice(0, 10) >= iso(today));

  return (
    <>
      <div className="sec"><h2>تقویم و مناسبت‌ها</h2></div>
      <Prayer />
      <section className="panel">
        <div className="panel-h">
          <div className="row-btns">
            <button className="btn" onClick={() => setYm(prevMonth(...ym))} aria-label="ماه قبل">›</button>
            <h2 style={{ minWidth: 150, textAlign: "center" }}>{FA_MONTHS[ym[1] - 1]} {faNum(ym[0])}</h2>
            <button className="btn" onClick={() => setYm(nextMonth(...ym))} aria-label="ماه بعد">‹</button>
          </div>
          <button className="btn" onClick={() => { setYm([tp.y, tp.m]); setSel(iso(today)); }}>امروز</button>
        </div>
        <small className="muted">قمری: {hijriSpan} · میلادی: {gregSpan}. تاریخ قمری بر اساس تقویم ام‌القری محاسبه می‌شود و ممکن است با تقویم رسمی ایران تا یک روز تفاوت داشته باشد؛ مناسبت‌های ثبت‌شده توسط مدیر مرجع هستند.</small>
        <div className="cal" role="grid" aria-label="تقویم ماهانه">
          {WEEKDAYS.map((w, i) => <div key={w} className={`cal-h ${i === 6 ? "fri" : ""}`}>{w}</div>)}
          {Array.from({ length: pad }).map((_, i) => <div key={`p${i}`} />)}
          {days.map((d) => {
            const p = parts(d, "persian"), h = parts(d, "islamic-umalqura");
            const key = iso(d), evs = byDay[key] ?? [];
            return (
              <button key={key} role="gridcell" className={`cal-d ${key === iso(today) ? "today" : ""} ${key === sel ? "sel" : ""} ${col(d) === 6 ? "fri" : ""}`}
                onClick={() => setSel(key)} aria-label={`${faNum(p.d)} ${FA_MONTHS[p.m - 1]}${evs.length ? "، " + evs[0].title : ""}`}>
                <b>{faNum(p.d)}</b>
                <small>{faNum(h.d)}</small>
                {evs.length > 0 && <i className="ev-dot" />}
              </button>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <h2>{WEEKDAYS[col(selDate)]} {faNum(sp.d)} {FA_MONTHS[sp.m - 1]} {faNum(sp.y)}</h2>
        <p className="muted">{faNum(sh.d)} {HIJRI_MONTHS[sh.m - 1]} {faNum(sh.y)} هجری قمری</p>
        {selEvents.length === 0 && <p className="muted">برای این روز مناسبتی ثبت نشده است.</p>}
        {selEvents.map((e) => (
          <article key={e.id} className="item"><b>{e.title}</b>{e.occasion && <small className="muted">{e.occasion}</small>}{e.description && <p>{e.description}</p>}</article>
        ))}
      </section>

      {upcoming.length > 0 && (
        <section className="panel">
          <h2>مناسبت‌های این ماه</h2>
          {upcoming.map((e) => {
            const d = new Date(e.event_date.slice(0, 10) + "T12:00:00Z"), p = parts(d, "persian");
            const left = Math.round((d.getTime() - today.getTime()) / 86400000);
            return <button key={e.id} className="item" onClick={() => setSel(e.event_date.slice(0, 10))} style={{ textAlign: "start" }}>
              <b>{e.title}</b><small className="muted">{faNum(p.d)} {FA_MONTHS[p.m - 1]} · {left === 0 ? "امروز" : `${faNum(left)} روز دیگر`}</small>
            </button>;
          })}
        </section>
      )}
    </>
  );
}
