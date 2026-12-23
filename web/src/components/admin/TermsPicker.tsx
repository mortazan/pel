"use client";

import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { aGet } from "@/lib/admin";

export type Terms = Record<"madah" | "sokhanran" | "poet" | "hayat" | "occasion" | "style" | "speech_topic" | "other", string[]>;
export const emptyTerms = (): Terms => ({ madah: [], sokhanran: [], poet: [], hayat: [], occasion: [], style: [], speech_topic: [], other: [] });

const GROUPS: [keyof Terms, string][] = [["madah", "مداحان"], ["sokhanran", "سخنرانان"], ["poet", "شاعران"], ["hayat", "هیئت‌ها"], ["occasion", "مناسبت‌ها"], ["style", "سبک‌ها"], ["speech_topic", "موضوعات سخنرانی"], ["other", "سایر دسته‌ها"]];
type Opt = { slug: string; name: string; avatar_url?: string; image_url?: string; role?: string; kind?: string };

function Group({ label, options, value, onChange }: { label: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const toggle = (slug: string) => onChange(value.includes(slug) ? value.filter((s) => s !== slug) : [...value, slug]);
  const chosen = value.map((s) => options.find((o) => o.slug === s)).filter(Boolean) as Opt[];
  return (
    <details className="terms-g">
      <summary>
        <b>{label}</b>
        <span className="muted">{chosen.length ? chosen.map((c) => c.name).join("، ") : "انتخاب نشده"}</span>
      </summary>
      {chosen.length > 0 && <div className="chips">{chosen.map((c) => <button type="button" key={c.slug} className="chip on" onClick={() => toggle(c.slug)} aria-label={`حذف ${c.name}`}>{c.name} ×</button>)}</div>}
      <input placeholder={`جست‌وجو در ${label}…`} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
      <div className="terms-list">
        {options.filter((o) => !q || o.name.includes(q)).map((o) => {
          const img = o.avatar_url || o.image_url;
          return (
            <label key={o.slug}>
              <input type="checkbox" checked={value.includes(o.slug)} onChange={() => toggle(o.slug)} />
              {img && <img src={img} alt="" loading="lazy" />}
              <span>{o.name}</span>
            </label>
          );
        })}
        {options.length === 0 && <p className="muted">هنوز موردی در مدیریت ثبت نشده است.</p>}
      </div>
    </details>
  );
}

// انتخاب چندتایی و اختیاری از همه گروه‌ها برای یک اثر
export default function TermsPicker({ value, onChange }: { value: Terms; onChange: (v: Terms) => void }) {
  const [opts, setOpts] = useState<Record<keyof Terms, Opt[]> | null>(null);
  useEffect(() => {
    Promise.all([clientFetch<Opt[]>("/artists"), clientFetch<Opt[]>("/categories"), aGet<Opt[]>("/poets"), aGet<Opt[]>("/hayats")]).then(([artists, cats, poets, hayats]) => {
      const c = cats ?? [], ar = artists ?? [];
      const kind = (k: string) => c.filter((x) => x.kind === k);
      setOpts({
        madah: ar.filter((x) => x.role === "madah"), sokhanran: ar.filter((x) => x.role === "sokhanran"),
        poet: poets ?? [], hayat: hayats ?? [], occasion: kind("occasion"), style: kind("style"), speech_topic: kind("speech_topic"),
        other: c.filter((x) => !["occasion", "style", "speech_topic"].includes(x.kind ?? "")),
      });
    });
  }, []);
  if (!opts) return <p className="muted">در حال بارگذاری فهرست‌ها…</p>;
  return (
    <div className="terms">
      {GROUPS.map(([k, l]) => <Group key={k} label={l} options={opts[k]} value={value[k] ?? []} onChange={(v) => onChange({ ...value, [k]: v })} />)}
    </div>
  );
}
