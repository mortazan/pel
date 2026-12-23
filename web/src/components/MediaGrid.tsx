"use client";

// فهرست شبکه‌ای آثار (سطر و ستون): تعداد ستون قابل انتخاب؛ یا صفحه‌بندی شماره‌دار (paged) یا بارگذاری خودکار با رسیدن به انتهای صفحه.
import { useCallback, useEffect, useRef, useState } from "react";
import { clientFetch } from "@/lib/client";
import { Card, normCard } from "@/lib/types";
import MediaCard from "./MediaCard";
import PlayAll from "./PlayAll";
import Pagination from "./Pagination";

// تعداد اثر در هر صفحه در حالت صفحه‌بندی (با پیش‌فرض API یکی است)
export const PER_PAGE = 24;
type PageInfo = { page: number; pages: number; total: number };
const readP = () => { try { return Math.max(1, Math.floor(Number(new URLSearchParams(window.location.search).get("p"))) || 1); } catch { return 1; } };

const KEY = "p3-cols";
const EVT = "p3-cols";
const OPTIONS = [0, 1, 2, 3, 4, 5, 6];
const fa = (n: number) => n.toLocaleString("fa-IR");

function useCols(): [number, (n: number) => void] {
  const [cols, setCols] = useState(0);
  useEffect(() => {
    const read = () => { try { const n = Number(localStorage.getItem(KEY)); setCols(OPTIONS.includes(n) ? n : 0); } catch {} };
    read();
    window.addEventListener(EVT, read);
    return () => window.removeEventListener(EVT, read);
  }, []);
  const set = (n: number) => { setCols(n); try { localStorage.setItem(KEY, String(n)); window.dispatchEvent(new Event(EVT)); } catch {} };
  return [cols, set];
}

type Props = {
  items: any[];
  title?: string;
  // مسیر API برای صفحه‌های بعدی (بدون cursor)
  endpoint?: string;
  next?: number | null;
  playAll?: boolean;
  // فقط ردیف‌های هوشمند: بدون انتخابگر ستون
  noPicker?: boolean;
  // صفحه‌بندی شماره‌دار به جای بارگذاری بی‌پایان؛ endpoint باید از /media با پارامتر page پشتیبانی کند
  paged?: boolean;
  // شماره صفحه و تعداد کل آثاری که سرور همراه items فرستاده
  page?: number;
  total?: number;
};

export default function MediaGrid({ items, title, endpoint, next = null, playAll = false, noPicker = false, paged = false, page = 1, total }: Props) {
  const [cols, setCols] = useCols();
  const [list, setList] = useState<Card[]>(() => (paged ? items.slice(0, PER_PAGE) : items).map(normCard));
  const [pg, setPg] = useState<PageInfo | null>(() => paged && typeof total === "number" ? { page, pages: Math.max(1, Math.ceil(total / PER_PAGE)), total } : null);
  const [pbusy, setPbusy] = useState(false);
  const [cursor, setCursor] = useState<number | null>(next);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const seq = useRef(0);
  const again = useRef<(p: number, push: boolean) => void>(() => {});

  // بارگذاری یک صفحه؛ push یعنی شماره صفحه در تاریخچه مرورگر ثبت شود تا دکمه بازگشت کار کند
  const load = useCallback(async (p: number, push: boolean) => {
    if (!endpoint) return;
    const my = ++seq.current;
    setPbusy(true);
    const d = await clientFetch<{ items: any[]; page: number; pages: number; total: number }>(`${endpoint}${endpoint.includes("?") ? "&" : "?"}page=${p}&limit=${PER_PAGE}`);
    if (my !== seq.current) return;
    setPbusy(false);
    if (!d?.items) { setFailed(true); return; }
    setFailed(false);
    const pages = Math.max(1, Number(d.pages) || 1);
    // اگر صفحه درخواستی دیگر وجود ندارد (مثلاً اثری حذف شده)، به صفحه آخر برو
    if (p > pages && pages >= 1 && Number(d.total) > 0) { again.current(pages, false); return; }
    setList(d.items.map(normCard));
    setPg({ page: Math.min(p, pages), pages, total: Number(d.total) || 0 });
    const u = new URL(window.location.href);
    if (p > 1) u.searchParams.set("p", String(p)); else u.searchParams.delete("p");
    if (u.href !== window.location.href) { if (push) history.pushState(history.state, "", u); else history.replaceState(history.state, "", u); }
    if (push && top.current) {
      const y = top.current.getBoundingClientRect().top + window.scrollY - 84;
      if (window.scrollY > y) window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    }
  }, [endpoint]);
  again.current = load;

  // صفحه نوشته‌شده در نشانی (?p=) و دکمه‌های عقب/جلوی مرورگر
  useEffect(() => {
    if (!paged || !endpoint) return;
    const p = readP();
    if (p !== page || typeof total !== "number") load(p, false);
    const pop = () => load(readP(), false);
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, endpoint]);

  const more = useCallback(async () => {
    if (!endpoint || cursor === null || busy.current) return;
    busy.current = true;
    setFailed(false);
    const d = await clientFetch<{ items: any[]; next_cursor: number | null }>(`${endpoint}${endpoint.includes("?") ? "&" : "?"}cursor=${cursor}`);
    busy.current = false;
    if (!d?.items) { setFailed(true); return; }
    setList((cur) => {
      const have = new Set(cur.map((c) => c.id));
      return [...cur, ...d.items.map(normCard).filter((c) => !have.has(c.id))];
    });
    setCursor(d.next_cursor ?? null);
  }, [endpoint, cursor]);

  useEffect(() => {
    const el = end.current;
    if (paged || !el || cursor === null || failed) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) more(); }, { rootMargin: "700px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, cursor, failed]);

  // «دوست ندارم» از منو، کارت را همان لحظه برمی‌دارد
  useEffect(() => {
    const h = (e: Event) => {
      const { id, value } = (e as CustomEvent<{ id: number; value: number }>).detail;
      if (value === -1) setList((c) => c.filter((x) => x.id !== id));
    };
    window.addEventListener("p3-feedback", h);
    return () => window.removeEventListener("p3-feedback", h);
  }, []);

  if (!list.length && !(paged && pbusy)) return null;
  return (
    <section ref={top} className={paged ? "mg-paged" : undefined}>
      <div className="sec">
        {title ? <h2>{title}</h2> : <span />}
        <span className="row-btns">
          {playAll && list.filter((c) => c.kind === "audio").length > 1 && <><PlayAll items={list} label="پخش همه" /><PlayAll items={list} shuffle label="تصادفی" /></>}
          {!noPicker && (
            <label className="colpick">تعداد در سطر
              <select value={cols} onChange={(e) => setCols(Number(e.target.value))}>
                {OPTIONS.map((n) => <option key={n} value={n}>{n ? fa(n) : "خودکار"}</option>)}
              </select>
            </label>
          )}
        </span>
      </div>
      <div className={`mgrid ${paged && pbusy ? "pg-busy" : ""}`} data-cols={cols || undefined} aria-busy={paged && pbusy}>{list.map((c) => <MediaCard key={c.id} c={c} list={list} />)}</div>
      {paged && pg && <Pagination page={pg.page} pages={pg.pages} total={pg.total} busy={pbusy} onPage={(p) => load(p, true)} label={title ? `صفحه‌بندی ${title}` : "صفحه‌بندی آثار"} />}
      {paged && failed && <div className="mgrid-end"><button className="btn" onClick={() => load(pg?.page ?? readP(), false)}>تلاش دوباره</button></div>}
      {!paged && cursor !== null && endpoint && (
        <div ref={end} className="mgrid-end">
          {failed ? <button className="btn" onClick={more}>تلاش دوباره</button> : <span className="muted" role="status">در حال بارگذاری…</span>}
        </div>
      )}
    </section>
  );
}

// همان شبکه برای فهرست‌هایی که کارت سفارشی دارند
export function CardGrid({ children, busy }: { children: React.ReactNode; busy?: boolean }) {
  const [cols, setCols] = useCols();
  return (
    <>
      <div className="colbar">
        <label className="colpick">تعداد در سطر
          <select value={cols} onChange={(e) => setCols(Number(e.target.value))}>
            {OPTIONS.map((n) => <option key={n} value={n}>{n ? fa(n) : "خودکار"}</option>)}
          </select>
        </label>
      </div>
      <div className="mgrid" data-cols={cols || undefined} aria-busy={busy}>{children}</div>
    </>
  );
}

// با نزدیک شدن به انتهای صفحه، onMore صدا زده می‌شود
export function AutoMore({ active, busy, onMore }: { active: boolean; busy: boolean; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fn = useRef(onMore);
  fn.current = onMore;
  useEffect(() => {
    const el = ref.current;
    if (!el || !active || busy) return;
    let done = false;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !done) { done = true; fn.current(); } }, { rootMargin: "700px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [active, busy]);
  return active ? <div ref={ref} className="mgrid-end">{busy && <span className="muted" role="status">در حال بارگذاری…</span>}</div> : null;
}
