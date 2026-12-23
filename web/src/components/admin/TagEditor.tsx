"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { aGet, aPut } from "@/lib/admin";
import { Notice, Section } from "./ui";

type Sug = { slug: string; name: string; where: string };

// ویرایش برچسب‌های یک اثر: افزودن با تکمیل خودکار، پیشنهاد هوشمند از عنوان/توضیح/متن شعر، ذخیره یکجا.
export default function TagEditor({ id }: { id: string }) {
  const [names, setNames] = useState<string[]>([]);
  const [sugs, setSugs] = useState<Sug[]>([]);
  const [opts, setOpts] = useState<string[]>([]);
  const [val, setVal] = useState("");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(true);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const d = await aGet<{ tags: { name: string }[]; suggestions: Sug[] }>(`/media/${id}/content-tags`);
    if (!d) return;
    setNames(d.tags.map((x) => x.name));
    setSugs(d.suggestions);
    setDirty(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    if (val.trim().length < 2) { setOpts([]); return; }
    t.current = setTimeout(async () => {
      const r = await aGet<any[]>(`/tags?q=${encodeURIComponent(val.trim())}`);
      setOpts((r ?? []).map((x) => x.name).filter((n) => !names.includes(n)).slice(0, 8));
    }, 250);
  }, [val, names]);

  const add = (n: string) => {
    n = n.replace(/^#/, "").trim();
    if (!n || names.includes(n) || names.length >= 30) return;
    setNames([...names, n]); setSugs((s) => s.filter((x) => x.name !== n)); setVal(""); setDirty(true);
  };
  const save = async () => {
    const r = await aPut(`/media/${id}/content-tags`, { tags: names });
    setOk(!!r); setMsg(r ? "برچسب‌ها ذخیره شد." : "ذخیره ناموفق بود."); if (r) load();
  };

  return (
    <Section title="برچسب‌ها (برای جست‌وجو و پیشنهاد مرتبط)" actions={<button className="btn pri" disabled={!dirty} onClick={save}>ذخیره برچسب‌ها</button>}>
      <Notice msg={msg} ok={ok} />
      <div className="tg-box">
        {names.map((n) => (
          <span key={n} className="chip tag on">{n}<button aria-label={`حذف ${n}`} onClick={() => { setNames(names.filter((x) => x !== n)); setDirty(true); }}>✕</button></span>
        ))}
        <input
          value={val} onChange={(e) => setVal(e.target.value)} placeholder={names.length ? "برچسب بعدی…" : "نوشتن برچسب و Enter"} list="tg-opts" aria-label="افزودن برچسب"
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "،" || e.key === ",") { e.preventDefault(); add(val); } else if (e.key === "Backspace" && !val && names.length) { setNames(names.slice(0, -1)); setDirty(true); } }}
        />
        <datalist id="tg-opts">{opts.map((o) => <option key={o} value={o} />)}</datalist>
      </div>
      {sugs.length > 0 && (
        <div>
          <small className="muted">پیشنهاد خودکار (نام این برچسب‌ها در متن اثر آمده است):</small>
          <div className="chips tagrow wrap">
            {sugs.map((s) => <button key={s.slug} className="chip tag" title={`یافت‌شده در ${s.where}`} onClick={() => add(s.name)}>+ {s.name}<small>{s.where}</small></button>)}
          </div>
        </div>
      )}
    </Section>
  );
}
