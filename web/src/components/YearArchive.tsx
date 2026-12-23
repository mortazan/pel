"use client";

// آرشیو سالانه: کاروسل سال‌های شمسی بالای فهرست آثار؛ با انتخاب هر سال فقط آثار همان سال نمایش داده می‌شود.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clientFetch } from "@/lib/client";
import MediaGrid from "./MediaGrid";

type Year = { year: number; n: number };
type Props = {
  items: any[];
  next?: number | null;
  // مسیر فهرست پیش‌فرض (همه سال‌ها)
  endpoint: string;
  // مسیر فهرست عمومی آثار با همان فیلتر، برای سال انتخابی (پیش‌فرض: همان endpoint)
  yearBase?: string;
  title?: string;
  playAll?: boolean;
  // دکمه/پیوندی که در دسکتاپ هم‌سطر آرشیو می‌آید (مثل «جست‌وجو و فیلتر پیشرفته»)
  lead?: ReactNode;
  // صفحه‌بندی شماره‌دار: شماره صفحه و تعداد کل آثاری که سرور همراه items فرستاده (فهرست همه سال‌ها)
  page?: number;
  total?: number;
};

const fa = (n: number) => n.toLocaleString("fa-IR", { useGrouping: false });
const faN = (n: number) => n.toLocaleString("fa-IR");

// سال‌های قمری که هر سال شمسی در بر می‌گیرد (مثلاً ۱۴۴۶–۱۴۴۷)
function hijriSpan(sh: number): string {
  try {
    const f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric" });
    const y = (d: Date) => parseInt(f.format(d), 10);
    const a = y(new Date(Date.UTC(sh + 621, 2, 22))), b = y(new Date(Date.UTC(sh + 622, 2, 19)));
    if (!a || !b) return "";
    return a === b ? `${fa(a)} ق` : `${fa(a)}–${fa(b % 100)} ق`;
  } catch { return ""; }
}

const qsOf = (path: string) => (path.includes("?") ? path.slice(path.indexOf("?") + 1) : "");

// نوار فشرده سال‌ها؛ هم در فهرست آثار و هم در صفحه جست‌وجو به کار می‌رود
export function YearBar({ years, year, onChoose, lead }: { years: Year[]; year: number; onChoose: (y: number) => void; lead?: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: false, end: false });
  const measure = () => {
    const el = track.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const x = Math.abs(el.scrollLeft);
    setEdge({ start: x > 4, end: x < max - 4 });
  };
  useEffect(() => {
    measure();
    const t = track.current, el = t?.querySelector<HTMLElement>(".yr.on");
    // فقط افقی جابه‌جا می‌شود تا صفحه به بالا و پایین نپرد
    if (t && el) t.scrollTo({ left: el.offsetLeft - t.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [years, year]);
  const slide = (dir: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * -el.clientWidth * 0.7, behavior: "smooth" });
  };
  const total = useMemo(() => years.reduce((s, y) => s + Number(y.n), 0), [years]);
  const max = useMemo(() => Math.max(1, ...years.map((y) => Number(y.n))), [years]);
  const bar = years.length > 0 && (
    <section className="yarch" aria-label="آرشیو سالانه">
      <div className="yarch-h" title={year ? `سال ${fa(year)} · ${faN(years.find((y) => y.year === year)?.n ?? 0)} اثر` : `${faN(years.length)} سال · ${faN(total)} اثر`}>
        <span className="yarch-t">آرشیو سال‌ها</span>
      </div>
      <div className="yarch-w" data-s={edge.start || undefined} data-e={edge.end || undefined}>
        <button type="button" className="yarch-nav prev" aria-label="سال‌های جدیدتر" onClick={() => slide(-1)} hidden={!edge.start}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div className="yarch-track" ref={track} onScroll={measure} role="listbox" aria-label="انتخاب سال">
          <button type="button" role="option" aria-selected={!year} className={`yr all ${!year ? "on" : ""}`} onClick={() => onChoose(0)}>
            <b>همه</b><em>{faN(total)}</em>
          </button>
          {years.map((y) => (
            <button key={y.year} type="button" role="option" aria-selected={year === y.year} className={`yr ${year === y.year ? "on" : ""}`} onClick={() => onChoose(y.year)}
              title={`${fa(y.year)} ش${hijriSpan(y.year) ? ` · ${hijriSpan(y.year)}` : ""} · ${faN(Number(y.n))} اثر`} style={{ ["--w" as any]: `${Math.max(10, (Number(y.n) / max) * 100)}%` }}>
              <b>{fa(y.year)}</b>
              <em>{faN(Number(y.n))}</em>
            </button>
          ))}
        </div>
        <button type="button" className="yarch-nav next" aria-label="سال‌های قدیمی‌تر" onClick={() => slide(1)} hidden={!edge.end}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="m15 6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
    </section>
  );
  if (!lead) return bar || null;
  return <div className={`yarch-row ${bar ? "" : "solo"}`}><div className="yarch-lead">{lead}</div>{bar}</div>;
}

export default function YearArchive({ items, next = null, endpoint, yearBase, title, playAll, lead, page = 1, total }: Props) {
  const base = yearBase ?? endpoint;
  // صفحه‌بندی همیشه از مسیر /media با همان فیلترها انجام می‌شود
  const listEp = base;
  const [years, setYears] = useState<Year[] | null>(null);
  const [year, setYear] = useState(0);
  const [data, setData] = useState<{ items: any[]; next: number | null; total?: number; page: number } | null>(null);
  const [busy, setBusy] = useState(false);

  // فهرست سال‌ها با همان فیلترهای صفحه (نوع، مداح، هیئت، دسته…)
  useEffect(() => {
    const p = new URLSearchParams(qsOf(base));
    p.delete("sort"); p.delete("cursor"); p.delete("year");
    let off = false;
    clientFetch<Year[]>(`/media-years?${p}`).then((d) => { if (!off) setYears(Array.isArray(d) ? d : []); });
    const y = Number(new URLSearchParams(window.location.search).get("year"));
    if (y > 1000) setYear(y);
    return () => { off = true; };
  }, [base]);

  useEffect(() => {
    if (!year) { setData(null); return; }
    let off = false;
    setBusy(true);
    const p = Math.max(1, Math.floor(Number(new URLSearchParams(window.location.search).get("p"))) || 1);
    const ep = `${base}${base.includes("?") ? "&" : "?"}year=${year}&page=${p}`;
    clientFetch<{ items: any[]; next_cursor: number | null; total?: number; page?: number }>(ep).then((d) => {
      if (off) return;
      setBusy(false);
      setData({ items: d?.items ?? [], next: d?.next_cursor ?? null, total: typeof d?.total === "number" ? d.total : undefined, page: Number(d?.page) || p });
    });
    return () => { off = true; };
  }, [year, base]);

  // سال در نشانی می‌ماند تا قابل اشتراک و بازگشت باشد
  const choose = (y: number) => {
    setYear(y);
    const u = new URL(window.location.href);
    if (y) u.searchParams.set("year", String(y)); else u.searchParams.delete("year");
    // با عوض شدن سال، صفحه‌بندی از صفحه اول شروع می‌شود
    u.searchParams.delete("p");
    history.replaceState(history.state, "", u);
  };
  const ep = year ? `${base}${base.includes("?") ? "&" : "?"}year=${year}` : endpoint;

  return (
    <>
      <YearBar years={years ?? []} year={year} onChoose={choose} lead={lead} />
      {year && busy ? (
        <div className="yarch-load" role="status"><span className="spin" />در حال بارگذاری آثار سال {fa(year)}…</div>
      ) : year && data ? (
        <>
          <MediaGrid key={ep} title={title ? `${title} · سال ${fa(year)}` : `آثار سال ${fa(year)}`} items={data.items} endpoint={ep} playAll={playAll} paged page={data.page} total={data.total} />
          {!data.items.length && <p className="muted">برای این سال اثری پیدا نشد.</p>}
        </>
      ) : (
        <MediaGrid key={`all:${listEp}`} title={title} items={items} endpoint={listEp} playAll={playAll} paged page={page} total={total} />
      )}
    </>
  );
}
