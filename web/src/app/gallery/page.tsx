"use client";

import { useCallback, useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";

type Img = { id: number; slug: string; title: string; url: string; thumb_url: string; width?: number; height?: number; orientation?: string; photographer?: string; place?: string; license?: string; tags?: string[] };
const ORI: [string, string][] = [["", "همه"], ["landscape", "افقی"], ["portrait", "عمودی"], ["square", "مربع"]];

export default function Gallery() {
  const [items, setItems] = useState<Img[]>([]);
  const [ori, setOri] = useState("");
  const [tag, setTag] = useState("");
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<Img | null>(null);

  const load = useCallback(async (cursor?: number) => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (ori) qs.set("orientation", ori);
    if (tag) qs.set("tag", tag);
    if (cursor) qs.set("cursor", String(cursor));
    const d = (await clientFetch<Img[]>(`/gallery?${qs}`)) ?? [];
    setItems((prev) => (cursor ? [...prev, ...d] : d));
    setMore(d.length === 48);
    setLoading(false);
  }, [ori, tag]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  const tags = Array.from(new Set(items.flatMap((i) => i.tags ?? []))).slice(0, 20);

  return (
    <>
      <div className="sec"><h2>گالری تصاویر</h2></div>
      <div className="chips">
        {ORI.map(([k, l]) => <button key={k} className={`chip ${ori === k ? "on" : ""}`} onClick={() => setOri(k)}>{l}</button>)}
        {tag && <button className="chip on" onClick={() => setTag("")}>#{tag} ✕</button>}
        {!tag && tags.map((t) => <button key={t} className="chip" onClick={() => setTag(t)}>#{t}</button>)}
      </div>
      {!loading && items.length === 0 && <p className="muted">تصویری یافت نشد.</p>}
      <div className="masonry">
        {items.map((i) => (
          <button key={i.id} className="m-item" onClick={() => setOpen(i)} aria-label={i.title}>
            <img src={i.thumb_url || i.url} alt={i.title} loading="lazy" width={i.width} height={i.height} />
          </button>
        ))}
      </div>
      {loading && <p className="muted">در حال بارگذاری…</p>}
      {more && !loading && <p style={{ marginTop: 16 }}><button className="btn" onClick={() => load(items[items.length - 1].id)}>بیشتر</button></p>}

      {open && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={open.title} onClick={() => setOpen(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <img src={open.url} alt={open.title} />
            <div className="lb-info">
              <b>{open.title}</b>
              <small className="muted">{[open.photographer && `عکاس: ${open.photographer}`, open.place, open.license && `مجوز: ${open.license}`].filter(Boolean).join(" · ")}</small>
              <div className="row-btns">
                <a className="btn pri" href={open.url} download>دریافت تصویر</a>
                <button className="btn" onClick={() => setOpen(null)}>بستن</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
