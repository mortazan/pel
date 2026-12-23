"use client";

// صفحات اختصاصی مداحان، سخنرانان، شاعران و هیئت‌ها: ساخت، ویرایش، فعال/غیرفعال و حذف.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { aDel, aGet, aPut, when } from "@/lib/admin";
import { Field, Notice, Section } from "@/components/admin/ui";
import ImagePicker from "@/components/admin/ImagePicker";
import Icon from "@/components/Icon";
import { artistPath } from "@/lib/paths";

type T = "artist" | "poet" | "hayat";
type Row = { type: T; id: number; slug: string; name: string; role: string; avatar_url: string; enabled: boolean | null; headline: string | null; updated_at: string | null; bio_len: number | null; photos: number | null };
type KV = { k: string; v: string };
type TL = { year: string; text: string };
type PL = { label: string; url: string };
type P = {
  id: number; slug: string; name: string; role?: string; avatar_url: string; enabled: boolean; headline: string; intro: string; bio: string; cover_url: string; photo_url: string;
  quote: string; quote_by: string; accent: string; facts: KV[]; timeline: TL[]; gallery: string[]; links: PL[]; updated_at: string | null;
};

const ROLE_FA: Record<string, string> = { madah: "مداح", sokhanran: "سخنران", poet: "شاعر", hayat: "هیئت" };
const FILTERS: [string, string][] = [["", "همه"], ["madah", "مداحان"], ["sokhanran", "سخنرانان"], ["poet", "شاعران"], ["hayat", "هیئت‌ها"]];
const ACCENTS: [string, string, string][] = [["gold", "طلایی", "#e8b65c"], ["teal", "فیروزه‌ای", "#3fb8a6"], ["crimson", "عنابی", "#d0525e"], ["indigo", "نیلی", "#6d7ff0"], ["emerald", "زمردی", "#3fae6a"], ["violet", "بنفش", "#a678e6"]];
const FACT_HINTS: Record<T, string[]> = {
  artist: ["نام کامل", "زادروز", "زادگاه", "سبک", "آغاز مداحی", "هیئت"],
  poet: ["نام کامل", "تخلص", "زادروز", "زادگاه", "قالب‌های شعری", "دفترهای شعر"],
  hayat: ["سال تأسیس", "بنیان‌گذار", "مداح ثابت", "محل برگزاری", "زمان جلسات"],
};
const fa = (n: number) => n.toLocaleString("fa-IR");
const pub = (t: T, slug: string, role?: string) => `${t === "artist" ? artistPath(slug, role) : t === "poet" ? `/poets/${encodeURIComponent(slug)}` : `/heyat-ha/${encodeURIComponent(slug)}`}/biography`;

export default function ProfilesAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [flt, setFlt] = useState("");
  const [st, setSt] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<{ type: T; id: number } | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { aGet<Row[]>("/profiles").then((r) => setRows(r ?? [])); }, []);
  useEffect(() => {
    load();
    const u = new URLSearchParams(location.search);
    const t = u.get("type") as T | null, id = Number(u.get("id"));
    if (t && ["artist", "poet", "hayat"].includes(t) && id > 0) setSel({ type: t, id });
  }, [load]);
  const pick = (s: { type: T; id: number } | null) => {
    setSel(s); setMsg("");
    history.replaceState(null, "", s ? `/admin/profiles?type=${s.type}&id=${s.id}` : "/admin/profiles");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const list = useMemo(() => (rows ?? []).filter((r) => (!flt || r.role === flt) && (!st || (st === "on" ? r.enabled : st === "off" ? r.enabled === false : r.enabled === null)) && (!q.trim() || r.name.includes(q.trim()))), [rows, flt, st, q]);
  const nOn = (rows ?? []).filter((r) => r.enabled).length, nDraft = (rows ?? []).filter((r) => r.enabled === false).length;

  if (sel) return <Editor key={`${sel.type}-${sel.id}`} sel={sel} onBack={(m) => { pick(null); setMsg(m ?? ""); load(); }} />;
  return (
    <>
      <Notice msg={msg} />
      <Section title="صفحات اختصاصی">
        <p className="muted">برای هر مداح، سخنران، شاعر یا هیئت می‌توانید صفحه‌ای زیبا با زندگی‌نامه، نقل‌قول، گاه‌شمار، گالری تصاویر و پیوندها بسازید. با فعال شدن صفحه، کلید «صفحه اختصاصی» در صفحه آثار او نمایش داده می‌شود.</p>
        <div className="pa-sum">
          <div><b>{fa(nOn)}</b><span>صفحه فعال</span></div>
          <div><b>{fa(nDraft)}</b><span>پیش‌نویس</span></div>
          <div><b>{fa((rows ?? []).length - nOn - nDraft)}</b><span>بدون صفحه</span></div>
        </div>
        <div className="pa-tools">
          <nav className="chips" aria-label="نوع">{FILTERS.map(([k, l]) => <button key={k} className={`chip ${flt === k ? "on" : ""}`} onClick={() => setFlt(k)}>{l}</button>)}</nav>
          <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="وضعیت">
            <option value="">همه وضعیت‌ها</option><option value="on">فعال</option><option value="off">پیش‌نویس</option><option value="none">بدون صفحه</option>
          </select>
          <input type="search" placeholder="جست‌وجوی نام…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {rows === null ? <p className="muted">در حال بارگذاری…</p> : !list.length ? <p className="muted">موردی پیدا نشد.</p> : (
          <div className="pa-grid">
            {list.map((r) => (
              <div key={`${r.type}-${r.id}`} className={`pa-card ${r.enabled ? "on" : r.enabled === false ? "draft" : ""}`}>
                <span className="pa-av" style={r.avatar_url ? { backgroundImage: `url(${r.avatar_url})` } : undefined}>{!r.avatar_url && r.name.trim()[0]}</span>
                <div className="pa-i">
                  <b>{r.name}</b>
                  <small>{ROLE_FA[r.role] ?? r.role}{r.headline ? ` · ${r.headline}` : ""}</small>
                  <span className={`pa-st ${r.enabled ? "on" : r.enabled === false ? "draft" : ""}`}>{r.enabled ? "فعال" : r.enabled === false ? "پیش‌نویس" : "بدون صفحه"}{r.updated_at ? ` · ${when(r.updated_at).split("،")[0]}` : ""}</span>
                </div>
                <div className="pa-act">
                  <button className={`btn sm ${r.enabled === null ? "pri" : ""}`} onClick={() => pick({ type: r.type, id: r.id })}><Icon name={r.enabled === null ? "plus" : "edit"} size={14} />{r.enabled === null ? "ساخت صفحه" : "ویرایش"}</button>
                  {r.enabled && <a className="btn sm ib-sq" href={pub(r.type, r.slug, r.role)} target="_blank" rel="noreferrer" title="مشاهده صفحه" aria-label="مشاهده صفحه"><Icon name="eye" size={14} /></a>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

function Rows<X extends Record<string, string>>({ items, set, cols, empty, max }: { items: X[]; set: (v: X[]) => void; cols: { key: keyof X; label: string; wide?: boolean; ltr?: boolean; area?: boolean }[]; empty: X; max: number }) {
  const up = (i: number, k: keyof X, v: string) => set(items.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const mv = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= items.length) return; const n = [...items]; [n[i], n[j]] = [n[j], n[i]]; set(n); };
  return (
    <div className="pa-rows">
      {items.map((it, i) => (
        <div key={i} className="pa-row">
          <span className="pa-n">{fa(i + 1)}</span>
          {cols.map((c) => c.area
            ? <textarea key={String(c.key)} rows={2} className={c.wide ? "w" : ""} placeholder={c.label} aria-label={c.label} value={it[c.key]} onChange={(e) => up(i, c.key, e.target.value)} />
            : <input key={String(c.key)} className={c.wide ? "w" : ""} dir={c.ltr ? "ltr" : undefined} placeholder={c.label} aria-label={c.label} value={it[c.key]} onChange={(e) => up(i, c.key, e.target.value)} />)}
          <div className="pa-rb">
            <button type="button" className="btn sm ib-sq" title="بالا" aria-label="بالا" disabled={i === 0} onClick={() => mv(i, -1)}><Icon name="chevup" size={14} /></button>
            <button type="button" className="btn sm ib-sq" title="پایین" aria-label="پایین" disabled={i === items.length - 1} onClick={() => mv(i, 1)}><Icon name="chevdown" size={14} /></button>
            <button type="button" className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={() => set(items.filter((_, j) => j !== i))}><Icon name="trash" size={14} /></button>
          </div>
        </div>
      ))}
      {items.length < max && <button type="button" className="btn sm pa-add" onClick={() => set([...items, { ...empty }])}><Icon name="plus" size={14} />افزودن ردیف</button>}
    </div>
  );
}

function Editor({ sel, onBack }: { sel: { type: T; id: number }; onBack: (msg?: string) => void }) {
  const [p, setP] = useState<P | null>(null);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const [gal, setGal] = useState("");
  useEffect(() => {
    aGet<P>(`/profiles/${sel.type}/${sel.id}`).then((r) => {
      if (!r) { setErr("این مورد پیدا نشد."); return; }
      setP({ ...r, facts: r.facts ?? [], timeline: r.timeline ?? [], gallery: r.gallery ?? [], links: r.links ?? [], enabled: r.updated_at ? r.enabled : true });
    });
  }, [sel]);
  if (!p) return <Section title="صفحه اختصاصی"><Notice msg={err} ok={false} />{!err && <p className="muted">در حال بارگذاری…</p>}<button className="btn" onClick={() => onBack()}>بازگشت</button></Section>;
  const set = <K extends keyof P>(k: K, v: P[K]) => setP((c) => (c ? { ...c, [k]: v } : c));
  const role = sel.type === "artist" ? p.role ?? "madah" : sel.type;
  async function save() {
    setBusy(true); setErr(""); setOk("");
    const r = await aPut(`/profiles/${sel.type}/${sel.id}`, p);
    setBusy(false);
    if (r) { setOk(p!.enabled ? "ذخیره و منتشر شد." : "به‌صورت پیش‌نویس ذخیره شد."); set("updated_at", new Date().toISOString()); }
    else setErr("ذخیره ناموفق بود. نشانی تصاویر باید از رسانه سایت یا با https:// باشد و پیوندها با http:// یا https:// شروع شوند.");
  }
  async function del() {
    if (!confirm(`صفحه اختصاصی «${p!.name}» حذف شود؟ خود ${ROLE_FA[role]} و آثارش حفظ می‌شوند.`)) return;
    await aDel(`/profiles/${sel.type}/${sel.id}`);
    onBack("صفحه اختصاصی حذف شد.");
  }
  const words = p.bio.trim() ? p.bio.trim().split(/\s+/).length : 0;
  return (
    <div className="pa-ed">
      <div className="pa-head">
        <button className="btn" onClick={() => onBack()}><span aria-hidden>›</span>بازگشت به فهرست</button>
        <span className="pa-av lg" style={p.photo_url || p.avatar_url ? { backgroundImage: `url(${p.photo_url || p.avatar_url})` } : undefined}>{!(p.photo_url || p.avatar_url) && p.name.trim()[0]}</span>
        <div className="pa-i"><b>{p.name}</b><small>صفحه اختصاصی {ROLE_FA[role]}{p.updated_at ? ` · آخرین ذخیره ${when(p.updated_at)}` : " · هنوز ذخیره نشده"}</small></div>
        <label className={`pa-sw ${p.enabled ? "on" : ""}`}>
          <input type="checkbox" checked={p.enabled} onChange={(e) => set("enabled", e.target.checked)} />
          <span className="pa-knob" aria-hidden /><span>{p.enabled ? "فعال (نمایش در سایت)" : "پیش‌نویس (پنهان)"}</span>
        </label>
      </div>
      <Notice msg={ok} /><Notice msg={err} ok={false} />

      <div className="pa-cols">
        <div className="pa-colm">
          <Section title="معرفی">
            <div className="grid2">
              <Field label="لقب یا عنوان کوتاه" hint="زیر نام نمایش داده می‌شود؛ مثلاً «مداح و ذاکر اهل‌بیت»"><input value={p.headline} maxLength={120} onChange={(e) => set("headline", e.target.value)} /></Field>
              <div className="fld"><span>رنگ اصلی صفحه</span>
                <div className="pa-acc">{ACCENTS.map(([k, l, c]) => <button key={k} type="button" className={p.accent === k ? "on" : ""} style={{ ["--c" as string]: c }} onClick={() => set("accent", k)} title={l} aria-label={l} aria-pressed={p.accent === k} />)}</div>
              </div>
              <div className="full"><Field label="خلاصه (پاراگراف آغازین)" hint="یک تا سه جمله؛ با خط درشت بالای زندگی‌نامه می‌آید و در نتایج جست‌وجو هم دیده می‌شود."><textarea rows={3} maxLength={600} value={p.intro} onChange={(e) => set("intro", e.target.value)} /></Field></div>
              <div className="full"><Field label="نقل‌قول یا بیت شاخص"><textarea rows={2} maxLength={400} value={p.quote} onChange={(e) => set("quote", e.target.value)} /></Field></div>
              <Field label="گوینده نقل‌قول"><input value={p.quote_by} maxLength={80} onChange={(e) => set("quote_by", e.target.value)} /></Field>
            </div>
          </Section>
          <Section title="زندگی‌نامه">
            <p className="muted pa-hint">بین پاراگراف‌ها یک خط خالی بگذارید. برای سرفصل، خط را با «## » و برای نقل‌قول با {"«> »"} شروع کنید.</p>
            <textarea className="pa-bio" rows={16} value={p.bio} onChange={(e) => set("bio", e.target.value)} placeholder={"## کودکی و نوجوانی\n\nمتن…\n\n## آغاز مداحی\n\nمتن…"} />
            <small className="muted">{fa(words)} واژه</small>
          </Section>
          <Section title="گاه‌شمار">
            <Rows items={p.timeline} set={(v) => set("timeline", v)} max={40} empty={{ year: "", text: "" }} cols={[{ key: "year", label: "سال (مثلاً ۱۳۷۵)" }, { key: "text", label: "رویداد", wide: true, area: true }]} />
          </Section>
        </div>

        <div className="pa-cols-side">
          <Section title="تصاویر">
            <ImagePicker label="تصویر پرتره" value={p.photo_url} onChange={(v) => set("photo_url", v)} />
            {!p.photo_url && p.avatar_url && <small className="muted">خالی بماند، تصویر پروفایل فعلی استفاده می‌شود.</small>}
            <ImagePicker label="تصویر کاور (سربرگ پهن)" value={p.cover_url} onChange={(v) => set("cover_url", v)} />
          </Section>
          <Section title="در یک نگاه">
            <Rows items={p.facts} set={(v) => set("facts", v)} max={12} empty={{ k: "", v: "" }} cols={[{ key: "k", label: "عنوان" }, { key: "v", label: "مقدار", wide: true }]} />
            {p.facts.length === 0 && <div className="chips pa-sugg">{FACT_HINTS[sel.type].map((h) => <button key={h} type="button" className="chip" onClick={() => set("facts", [...p.facts, { k: h, v: "" }])}>+ {h}</button>)}</div>}
          </Section>
          <Section title="پیوندها">
            <Rows items={p.links} set={(v) => set("links", v)} max={12} empty={{ label: "", url: "" }} cols={[{ key: "label", label: "عنوان (مثلاً اینستاگرام)" }, { key: "url", label: "https://", ltr: true, wide: true }]} />
          </Section>
        </div>
      </div>

      <Section title={`گالری تصاویر (${fa(p.gallery.length)})`}>
        <div className="pa-gal">
          {p.gallery.map((g, i) => (
            <div key={g + i} className="pa-gi" style={{ backgroundImage: `url(${g})` }}>
              <div>
                <button type="button" className="ib-sq" aria-label="جابه‌جایی به قبل" disabled={i === 0} onClick={() => { const n = [...p.gallery]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set("gallery", n); }}>›</button>
                <button type="button" className="ib-sq" aria-label="جابه‌جایی به بعد" disabled={i === p.gallery.length - 1} onClick={() => { const n = [...p.gallery]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; set("gallery", n); }}>‹</button>
                <button type="button" className="ib-sq bad" aria-label="حذف تصویر" onClick={() => set("gallery", p.gallery.filter((_, j) => j !== i))}><Icon name="trash" size={13} /></button>
              </div>
            </div>
          ))}
        </div>
        {p.gallery.length < 24 && <ImagePicker key={p.gallery.length} label="افزودن تصویر به گالری" value={gal} onChange={(v) => { if (v) { set("gallery", [...p.gallery, v]); setGal(""); } }} />}
      </Section>

      <div className="pa-save">
        <button className="btn pri" disabled={busy} onClick={save}><Icon name="check" size={16} />{busy ? "در حال ذخیره…" : p.enabled ? "ذخیره و انتشار" : "ذخیره پیش‌نویس"}</button>
        {p.updated_at && p.enabled && <Link className="btn" href={pub(sel.type, p.slug, p.role)} target="_blank"><Icon name="eye" size={16} />مشاهده صفحه</Link>}
        {p.updated_at && <button className="btn danger" onClick={del}><Icon name="trash" size={16} />حذف صفحه</button>}
      </div>
    </div>
  );
}
