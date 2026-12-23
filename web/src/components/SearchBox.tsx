"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Icon from "./Icon";
import { clientFetch } from "@/lib/client";

type Sug = {
  media: { id: number; slug: string; title: string; artist?: string; kind: string }[];
  artists: { slug: string; name: string }[];
  categories: { slug: string; name: string }[];
  tags?: { slug: string; name: string }[];
};
type Item = { key: string; label: string; sub?: string; href: string };

const RECENT_KEY = "p3_recent_searches";
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); } catch { return []; } };

export default function SearchBox() {
  const r = useRouter();
  const id = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sug, setSug] = useState<Sug | null>(null);
  const [popular, setPopular] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const [kind, setKind] = useState<"" | "video" | "audio">("");
  const inp = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const term = q.trim();

  useEffect(() => { setRecent(readRecent()); clientFetch<string[]>("/search/popular").then((d) => setPopular(d ?? [])); }, []);

  useEffect(() => {
    if (term.length < 2) { setSug(null); return; }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const d = await clientFetch<Sug>(`/search/suggest?q=${encodeURIComponent(term)}`);
      if (n === seq.current) setSug(d);
    }, 180);
    return () => clearTimeout(t);
  }, [term]);

  // میان‌بر «/» برای رفتن به جست‌وجو از هر جای صفحه
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input,textarea,select,[contenteditable=true]")) return;
      e.preventDefault(); inp.current?.focus();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  useEffect(() => {
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);

  const remember = useCallback((s: string) => {
    const next = [s, ...readRecent().filter((x) => x !== s)].slice(0, 8);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    setRecent(next);
  }, []);

  const searchHref = (s: string) => `/search?q=${encodeURIComponent(s)}${kind ? `&kind=${kind}` : ""}`;

  const items: Item[] = useMemo(() => {
    if (term.length >= 2) {
      const out: Item[] = [{ key: "all", label: `جست‌وجوی «${term}»`, href: searchHref(term) }];
      sug?.media.forEach((m) => out.push({ key: `m${m.id}`, label: m.title, sub: `${m.kind === "audio" ? "صوت" : "ویدئو"}${m.artist ? ` · ${m.artist}` : ""}`, href: `/m/${m.slug}` }));
      sug?.artists.forEach((a) => out.push({ key: `a${a.slug}`, label: a.name, sub: "مداح", href: `/artists/${a.slug}` }));
      sug?.categories.forEach((c) => out.push({ key: `c${c.slug}`, label: c.name, sub: "دسته", href: `/categories/${c.slug}` }));
      sug?.tags?.forEach((t) => out.push({ key: `t${t.slug}`, label: `#${t.name}`, sub: "برچسب", href: `/tags/${encodeURIComponent(t.slug)}` }));
      return out;
    }
    return [
      ...recent.map((s) => ({ key: `r${s}`, label: s, sub: "اخیر", href: searchHref(s) })),
      ...popular.filter((p) => !recent.includes(p)).slice(0, 6).map((s) => ({ key: `p${s}`, label: s, sub: "پرجست‌وجو", href: searchHref(s) })),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, sug, recent, popular, kind]);

  function go(it?: Item) {
    setOpen(false);
    if (it) {
      if (it.key === "all" || it.key[0] === "r" || it.key[0] === "p") remember(it.key === "all" ? term : it.label);
      r.push(it.href);
    } else if (term) { remember(term); r.push(searchHref(term)); }
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, -1)); }
    else if (e.key === "Escape") setOpen(false);
    else if (e.key === "Enter") { e.preventDefault(); go(active >= 0 ? items[active] : undefined); }
  }

  const listId = `${id}-list`;
  return (
    <div className="sbox" ref={box}>
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); go(active >= 0 ? items[active] : undefined); }}>
        <Icon name="search" size={18} />
        <input ref={inp}
          value={q} onChange={(e) => { setQ(e.target.value); setActive(-1); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
          placeholder="جست‌وجوی مداح، مداحی، سخنرانی یا متن شعر…" aria-label="جست‌وجو" autoComplete="off"
          role="combobox" aria-expanded={open && items.length > 0} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        />
        {q && <button type="button" className="x" aria-label="پاک کردن" onClick={() => { setQ(""); setSug(null); inp.current?.focus(); }}><Icon name="close" size={15} /></button>}
        {!q && <kbd className="s-kbd" aria-hidden>/</kbd>}
        <div className="s-kind" role="radiogroup" aria-label="نوع">
          {([["", "همه"], ["video", "ویدئو"], ["audio", "صوت"]] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} className={kind === v ? "on" : ""} onClick={() => setKind(v)}>{l}</button>
          ))}
        </div>
      </form>
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="sug">
          {term.length < 2 && recent.length > 0 && (
            <li className="sug-h" role="presentation">
              جست‌وجوهای اخیر
              <button type="button" onClick={() => { localStorage.removeItem(RECENT_KEY); setRecent([]); }}>پاک کردن</button>
            </li>
          )}
          {items.map((it, i) => (
            <li key={it.key} id={`${id}-${i}`} role="option" aria-selected={i === active} className={i === active ? "on" : ""}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); go(it); }}>
              <span>{it.label}</span>{it.sub && <small>{it.sub}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
