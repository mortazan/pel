"use client";

import Link from "@/components/Link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { clientFetch } from "@/lib/client";
import { normCard } from "@/lib/types";
import {
  activeFilterCount, DURATIONS, parseState, PERIODS, SearchRes, SearchState, snippetParts, SORTS, toApiParams, toPageParams,
} from "@/lib/search";
import { AutoMore, CardGrid } from "@/components/MediaGrid";
import MediaCard from "@/components/MediaCard";
import QueueAll from "@/components/QueueAll";
import { YearBar } from "@/components/YearArchive";

type Opt = { value: string; label: string; count?: number };
const fa = (n: number) => n.toLocaleString("fa-IR");

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset className="fg"><legend>{title}</legend>{children}</fieldset>;
}

function Checks({ opts, selected, onToggle, limit = 8 }: { opts: Opt[]; selected: string[]; onToggle: (v: string) => void; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? opts : opts.slice(0, limit);
  if (!opts.length) return <small className="muted">موردی نیست</small>;
  return (
    <>
      {shown.map((o) => (
        <label key={o.value} className="fc">
          <input type="checkbox" checked={selected.includes(o.value)} onChange={() => onToggle(o.value)} />
          <span>{o.label}</span>{o.count !== undefined && <small>{fa(o.count)}</small>}
        </label>
      ))}
      {opts.length > limit && <button type="button" className="more" onClick={() => setAll(!all)}>{all ? "کمتر" : `نمایش ${fa(opts.length - limit)} مورد دیگر`}</button>}
    </>
  );
}


function SearchView() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const st = useMemo(() => parseState(new URLSearchParams(sp.toString())), [sp]);
  const [res, setRes] = useState<SearchRes | null>(null);
  const [err, setErr] = useState("");
  const [names, setNames] = useState<{ artists: Record<string, string>; cats: Record<string, string>; poets: Record<string, string>; hayats: Record<string, string>; tags: Record<string, string> }>({ artists: {}, cats: {}, poets: {}, hayats: {}, tags: {} });
  const [popular, setPopular] = useState<string[]>([]);
  const [panel, setPanel] = useState(false);
  const [qInput, setQInput] = useState(st.q);
  const seq = useRef(0);
  // صفحه‌های بعدی با اسکرول به همین نتیجه اضافه می‌شوند
  const [last, setLast] = useState(1);
  const [busy, setBusy] = useState(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    clientFetch<any[]>("/artists").then((d) => setNames((n) => ({ ...n, artists: Object.fromEntries((d ?? []).map((a) => [a.slug, a.name])) })));
    clientFetch<any[]>("/categories").then((d) => setNames((n) => ({ ...n, cats: Object.fromEntries((d ?? []).map((c) => [c.slug, c.name])) })));
    clientFetch<any[]>("/poets").then((d) => setNames((n) => ({ ...n, poets: Object.fromEntries((d ?? []).map((a) => [a.slug, a.name])) })));
    clientFetch<any[]>("/hayats").then((d) => setNames((n) => ({ ...n, hayats: Object.fromEntries((d ?? []).map((a) => [a.slug, a.name])) })));
    clientFetch<any[]>("/tags?limit=200").then((d) => setNames((n) => ({ ...n, tags: Object.fromEntries((d ?? []).map((a) => [a.slug, a.name])) })));
    clientFetch<string[]>("/search/popular").then((d) => setPopular(d ?? []));
  }, []);

  useEffect(() => { setQInput(st.q); }, [st.q]);

  const apply = useCallback((patch: Partial<SearchState>) => {
    const next: SearchState = { ...st, page: 1, ...patch };
    const qs = toPageParams(next).toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  }, [st, router, path]);

  // جست‌وجوی هم‌زمان با تایپ در همین صفحه (با تأخیر)
  useEffect(() => {
    if (qInput === st.q) return;
    const t = setTimeout(() => apply({ q: qInput }), 400);
    return () => clearTimeout(t);
  }, [qInput, st.q, apply]);

  useEffect(() => {
    const n = ++seq.current;
    setErr(""); setStuck(false); setBusy(false);
    clientFetch<SearchRes>(`/search?${toApiParams(st)}`).then((d) => {
      if (n !== seq.current) return;
      if (!d) { setErr("جست‌وجو در دسترس نیست. کمی بعد دوباره تلاش کنید."); setRes(null); } else { setRes(d); setLast(d.page); }
    });
  }, [st]);

  const more = () => {
    const n = seq.current;
    setBusy(true); setStuck(false);
    clientFetch<SearchRes>(`/search?${toApiParams({ ...st, page: last + 1 })}`).then((d) => {
      if (n !== seq.current) return;
      setBusy(false);
      if (!d) { setStuck(true); return; }
      setLast(d.page);
      setRes((r) => (r ? { ...r, pages: d.pages, hits: [...r.hits, ...d.hits.filter((h) => !r.hits.some((x) => x.id === h.id))] } : d));
    });
  };

  // همه نتیجه‌ها (نه فقط آنچه روی صفحه آمده) تا سقف ۲۰۰ مورد
  const allHits = async () => {
    const hits = [...(res?.hits ?? [])];
    for (let page = last + 1; res && page <= res.pages && hits.length < 200; page++) {
      const d = await clientFetch<SearchRes>(`/search?${toApiParams({ ...st, page })}`);
      if (!d) break;
      hits.push(...d.hits);
    }
    return hits.slice(0, 200).map(normCard);
  };

  const toggle = (key: "artist" | "category" | "tag" | "poet" | "hayat") => (v: string) =>
    apply({ [key]: st[key].includes(v) ? st[key].filter((x) => x !== v) : [...st[key], v] } as Partial<SearchState>);

  const opts = (dist: Record<string, number> | undefined, sel: string[], label: (v: string) => string): Opt[] => {
    const m = { ...(dist ?? {}) };
    sel.forEach((s) => { if (!(s in m)) m[s] = 0; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count, label: label(value) }));
  };

  const kindDist = res?.facets.kind ?? {};
  // سال‌ها از شمارش نتیجه‌های همین جست‌وجو (بدون فیلتر سال) می‌آیند تا با تغییر سال، بقیه سال‌ها پنهان نشوند
  const [yearsAll, setYearsAll] = useState<{ year: number; n: number }[]>([]);
  const yearKey = toApiParams({ ...st, year: 0, page: 1, sort: "" }).toString();
  useEffect(() => {
    let off = false;
    const fromFacet = (f?: Record<string, number>) => Object.entries(f ?? {}).map(([y, n]) => ({ year: Number(y), n })).filter((x) => x.year > 1000).sort((a, b) => b.year - a.year);
    const p = new URLSearchParams(yearKey); p.set("limit", "1");
    clientFetch<SearchRes>(`/search?${p}`).then((d) => {
      if (off) return;
      if (d && !d.degraded) { setYearsAll(fromFacet(d.facets.year_sh)); return; }
      // جست‌وجوی ساده (بدون Meilisearch): شمارش سال‌ها از فهرست عمومی آثار با فیلترهای ساده
      const q = new URLSearchParams();
      if (st.kind) q.set("kind", st.kind);
      if (st.artist[0]) q.set("artist", st.artist[0]);
      if (st.poet[0]) q.set("poet", st.poet[0]);
      if (st.hayat[0]) q.set("hayat", st.hayat[0]);
      if (st.category[0]) q.set("category", st.category[0]);
      if (st.tag[0]) q.set("tag", st.tag[0]);
      clientFetch<{ year: number; n: number }[]>(`/media-years?${q}`).then((y) => { if (!off) setYearsAll(Array.isArray(y) ? y : []); });
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearKey]);
  const tagStrip = opts(res?.facets.tags, [], (v) => names.tags[v] ?? v).filter((o) => !st.tag.includes(o.value) && o.count).slice(0, 12);
  const nFilters = activeFilterCount(st);
  const chips: { label: string; off: () => void }[] = [
    ...(st.kind ? [{ label: st.kind === "audio" ? "صوت" : "ویدئو", off: () => apply({ kind: "" }) }] : []),
    ...st.artist.map((a) => ({ label: names.artists[a] ?? a, off: () => toggle("artist")(a) })),
    ...st.category.map((c) => ({ label: names.cats[c] ?? c, off: () => toggle("category")(c) })),
    ...st.tag.map((c) => ({ label: `#${names.tags[c] ?? c}`, off: () => toggle("tag")(c) })),
    ...st.poet.map((c) => ({ label: `شاعر: ${names.poets[c] ?? c}`, off: () => toggle("poet")(c) })),
    ...st.hayat.map((c) => ({ label: `هیئت: ${names.hayats[c] ?? c}`, off: () => toggle("hayat")(c) })),
    ...(st.lyrics ? [{ label: "دارای متن شعر", off: () => apply({ lyrics: false }) }] : []),
    ...(st.dur ? [{ label: DURATIONS.find((d) => d.id === st.dur)!.label, off: () => apply({ dur: "" }) }] : []),
    ...(st.period ? [{ label: PERIODS.find((p) => p.id === st.period)!.label, off: () => apply({ period: "" }) }] : []),
    ...(st.year ? [{ label: `سال ${st.year.toLocaleString("fa-IR", { useGrouping: false })}`, off: () => apply({ year: 0 }) }] : []),
  ];

  const filters = (
    <div className="filters-body">
      <Group title="نوع">
        {([["", "همه"], ["audio", "صوت"], ["video", "ویدئو"]] as const).map(([v, l]) => (
          <label key={v} className="fc">
            <input type="radio" name="kind" checked={st.kind === v} onChange={() => apply({ kind: v })} />
            <span>{l}</span>{v && kindDist[v] !== undefined && <small>{fa(kindDist[v])}</small>}
          </label>
        ))}
      </Group>
      <Group title="برچسب"><Checks opts={opts(res?.facets.tags, st.tag, (v) => names.tags[v] ?? v)} selected={st.tag} onToggle={toggle("tag")} /></Group>
      <Group title="مداح / سخنران"><Checks opts={opts(res?.facets.artist_slug, st.artist, (v) => names.artists[v] ?? v)} selected={st.artist} onToggle={toggle("artist")} /></Group>
      <Group title="شاعر"><Checks opts={opts(res?.facets.poet_slug, st.poet, (v) => names.poets[v] ?? v)} selected={st.poet} onToggle={toggle("poet")} /></Group>
      <Group title="هیئت"><Checks opts={opts(res?.facets.hayat_slug, st.hayat, (v) => names.hayats[v] ?? v)} selected={st.hayat} onToggle={toggle("hayat")} /></Group>
      <Group title="دسته‌بندی"><Checks opts={opts(res?.facets.categories, st.category, (v) => names.cats[v] ?? v)} selected={st.category} onToggle={toggle("category")} /></Group>
      <Group title="مدت">
        {DURATIONS.map((d) => (
          <label key={d.id} className="fc"><input type="radio" name="dur" checked={st.dur === d.id} onChange={() => apply({ dur: d.id })} /><span>{d.label}</span></label>
        ))}
        {st.dur && <button type="button" className="more" onClick={() => apply({ dur: "" })}>همه مدت‌ها</button>}
      </Group>
      <Group title="زمان انتشار">
        {PERIODS.map((p) => (
          <label key={p.id} className="fc"><input type="radio" name="period" checked={st.period === p.id} onChange={() => apply({ period: p.id })} /><span>{p.label}</span></label>
        ))}
        {st.period && <button type="button" className="more" onClick={() => apply({ period: "" })}>هر زمان</button>}
      </Group>
      <Group title="ویژگی">
        <label className="fc"><input type="checkbox" checked={st.lyrics} onChange={(e) => apply({ lyrics: e.target.checked })} /><span>دارای متن شعر</span></label>
      </Group>
    </div>
  );

  return (
    <>
      <div className="sx-head">
        <form role="search" onSubmit={(e) => { e.preventDefault(); apply({ q: qInput }); }}>
          <input className="sx-q" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="عنوان، مداح یا بخشی از متن شعر…" aria-label="عبارت جست‌وجو" />
        </form>
        <div className="sx-tools">
          <button className="btn sx-open" onClick={() => setPanel(true)}>فیلترها{nFilters ? ` (${fa(nFilters)})` : ""}</button>
          <label className="sx-sort">مرتب‌سازی
            <select value={st.sort} onChange={(e) => apply({ sort: e.target.value })}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="chips" aria-label="فیلترهای فعال">
          {chips.map((c) => <button key={c.label} className="chip on" onClick={c.off}>{c.label} ✕</button>)}
          <button className="chip" onClick={() => apply({ kind: "", artist: [], category: [], tag: [], poet: [], hayat: [], lyrics: false, dur: "", period: "", year: 0 })}>پاک کردن همه</button>
        </div>
      )}

      <div className="sx-years"><YearBar years={yearsAll} year={st.year} onChoose={(y) => apply({ year: y })} /></div>

      {!res && !err && <div className="chips tagrow" aria-hidden />}
      {tagStrip.length > 0 && (
        <div className="chips tagrow" aria-label="برچسب‌های پیشنهادی برای محدودکردن نتیجه">
          {tagStrip.map((o) => <button key={o.value} className="chip tag" onClick={() => toggle("tag")(o.value)}>{o.label}<small>{fa(o.count ?? 0)}</small></button>)}
        </div>
      )}

      <div className="sx">
        <aside className={`sx-filters ${panel ? "open" : ""}`} aria-label="فیلترها">
          <div className="sx-fh"><b>فیلترها</b><button className="btn" onClick={() => setPanel(false)}>بستن</button></div>
          {(res || err) && filters}
          <div className="sx-fa"><button className="btn pri" onClick={() => setPanel(false)}>نمایش {res ? fa(res.total) : ""} نتیجه</button></div>
        </aside>

        <section aria-live="polite">
          {err && <p role="alert" style={{ color: "#ff8a8d" }}>{err}</p>}
          {!res && !err && <p className="muted">در حال جست‌وجو…</p>}
          {res && (
            <>
              <p className="muted sx-count">
                {res.degraded ? "جست‌وجوی ساده (جست‌وجوی پیشرفته موقتاً در دسترس نیست)" : `${fa(res.total)} نتیجه`}
                {st.q && <> برای «{st.q}»</>}
              </p>
              {res.hits.length === 0 && (
                <div className="panel">
                  <b>نتیجه‌ای پیدا نشد.</b>
                  <p className="muted">املای دیگری را امتحان کنید، عبارت کوتاه‌تری بنویسید{nFilters ? " یا فیلترها را کم کنید" : ""}.</p>
                  {nFilters > 0 && <div><button className="btn" onClick={() => apply({ kind: "", artist: [], category: [], tag: [], poet: [], hayat: [], lyrics: false, dur: "", period: "", year: 0 })}>پاک کردن فیلترها</button></div>}
                  {popular.length > 0 && (
                    <div className="chips">{popular.map((p) => <Link key={p} href={`/search?q=${encodeURIComponent(p)}`} className="chip">{p}</Link>)}</div>
                  )}
                </div>
              )}
              {res.hits.length > 0 && (
                <div className="sx-queue">
                  <QueueAll key={toApiParams(st).toString()} getCards={allHits} label={res.total > 200 ? `افزودن ${fa(200)} نتیجه نخست به صف` : "افزودن همه نتیجه‌ها به صف"} />
                </div>
              )}
              <CardGrid>
                {res.hits.map((h) => (
                  <div key={h.id} className="sx-hit">
                    <MediaCard c={normCard(h)} />
                    {h.snippet && (
                      <p className="snip" lang="fa">
                        {snippetParts(h.snippet).map((p, i) => p.hit ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>)}
                      </p>
                    )}
                    {h.verse && <Link className="verse" href={`/m/${h.slug}?t=${Math.floor(h.verse.t)}`}>▶ پخش از همین مصرع · {Math.floor(h.verse.t / 60).toLocaleString("fa-IR")}:{String(Math.floor(h.verse.t % 60)).padStart(2, "0").replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d])}</Link>}
                  </div>
                ))}
              </CardGrid>
              <AutoMore active={last < res.pages && !stuck} busy={busy} onMore={more} />
              {stuck && <p><button className="btn" onClick={more}>تلاش دوباره</button></p>}
            </>
          )}
        </section>
      </div>
      {panel && <div className="sx-scrim" onClick={() => setPanel(false)} />}
    </>
  );
}

export default function SearchPage() {
  return <Suspense fallback={<div className="sx-wait" />}><SearchView /></Suspense>;
}
