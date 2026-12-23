"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { clientFetch } from "@/lib/client";
import { aDel, aPost, aPut } from "@/lib/admin";
import { faNum, FA_MONTHS, HIJRI_MONTHS, hijriLabel, hijriToDate, iso, parts, shamsiLabel, shamsiToDate, todayLocal, WEEKDAYS, col } from "@/lib/calendar";
import { Field, Notice, Section } from "@/components/admin/ui";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

type Ev = { id: number; title: string; occasion: string; event_date: string; hijri_label: string; shamsi_label: string; description: string; category_slug: string };
type Base = "shamsi" | "hijri" | "gregorian";

function Creator({ onDone, onCancel }: { onDone: (msg: string) => void; onCancel: () => void }) {
  const t = useMemo(() => todayLocal(), []);
  const tp = parts(t, "persian");
  const [base, setBase] = useState<Base>("shamsi");
  const [y, setY] = useState(tp.y);
  const [m, setM] = useState(1);
  const [d, setD] = useState(1);
  const [greg, setGreg] = useState(iso(t));
  const [years, setYears] = useState(1);
  const [f, setF] = useState({ title: "", occasion: "", description: "", category_slug: "" });
  const [cats, setCats] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  useEffect(() => { clientFetch<any[]>("/categories").then((x) => setCats(x ?? [])); }, []);

  const dates = useMemo(() => {
    const out: Date[] = [];
    const n = base === "gregorian" ? 1 : Math.max(1, Math.min(20, years));
    for (let k = 0; k < n; k++) {
      const dt = base === "shamsi" ? shamsiToDate(y + k, m, d) : base === "hijri" ? hijriToDate(y + k, m, d) : new Date(greg + "T12:00:00Z");
      if (dt && !isNaN(dt.getTime())) out.push(dt);
    }
    return out;
  }, [base, y, m, d, greg, years]);

  async function save() {
    const items = dates.map((dt) => ({ ...f, date: iso(dt), shamsi_label: shamsiLabel(dt), hijri_label: hijriLabel(dt) }));
    const r = await aPost<{ created: number }>("/events/bulk", items);
    setBad(!r);
    setMsg(r ? `${faNum(r.created)} مناسبت ثبت شد.` : "ثبت ناموفق بود.");
    if (r) { setF({ title: "", occasion: "", description: "", category_slug: "" }); onDone(`${faNum(r.created)} مناسبت ثبت شد.`); }
  }

  const months = base === "hijri" ? HIJRI_MONTHS : FA_MONTHS;
  return (
    <>
      <Notice msg={msg} ok={!bad} />
      <div className="checks">
        {([["shamsi", "تاریخ شمسی"], ["hijri", "تاریخ قمری"], ["gregorian", "تاریخ میلادی"]] as [Base, string][]).map(([k, l]) => (
          <label key={k}><input type="radio" name="base" checked={base === k} onChange={() => { setBase(k); setY(k === "hijri" ? parts(t, "islamic-umalqura").y : tp.y); }} />{l}</label>
        ))}
      </div>
      <div className="grid2">
        <Field label="عنوان"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="نوع مناسبت (مثلاً شهادت، ولادت، عید)"><input value={f.occasion} onChange={(e) => setF({ ...f, occasion: e.target.value })} /></Field>
        {base === "gregorian" ? (
          <Field label="تاریخ"><input type="date" dir="ltr" value={greg} onChange={(e) => setGreg(e.target.value)} /></Field>
        ) : (
          <div className="fld"><span>تاریخ</span>
            <div className="inline">
              <input type="number" dir="ltr" min={1} max={31} value={d} onChange={(e) => setD(+e.target.value)} aria-label="روز" />
              <select value={m} onChange={(e) => setM(+e.target.value)} aria-label="ماه">{months.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
              <input type="number" dir="ltr" value={y} onChange={(e) => setY(+e.target.value)} aria-label="سال" />
            </div>
          </div>
        )}
        {base !== "gregorian" && <Field label="ثبت برای چند سال پیاپی" hint="برای مناسبت‌های ثابت سالانه، تاریخ هر سال خودکار محاسبه می‌شود."><input type="number" min={1} max={20} dir="ltr" value={years} onChange={(e) => setYears(+e.target.value)} /></Field>}
        <Field label="دسته مرتبط (برای پیشنهاد مداحی)">
          <select value={f.category_slug} onChange={(e) => setF({ ...f, category_slug: e.target.value })}><option value="">—</option>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
        </Field>
        <Field label="توضیح"><textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <div className="item">
        <b>پیش‌نمایش ({faNum(dates.length)} مورد)</b>
        {dates.length === 0 && <small className="muted">تاریخ نامعتبر است.</small>}
        {dates.slice(0, 6).map((dt) => <small key={iso(dt)} className="muted">{WEEKDAYS[col(dt)]} · {shamsiLabel(dt)} {faNum(parts(dt, "persian").y)} · {hijriLabel(dt)} {faNum(parts(dt, "islamic-umalqura").y)} · {iso(dt)}</small>)}
        {dates.length > 6 && <small className="muted">و {faNum(dates.length - 6)} مورد دیگر…</small>}
        <small className="muted">تاریخ قمری بر پایه تقویم ام‌القری محاسبه می‌شود و ممکن است با رؤیت هلال در ایران یک روز اختلاف داشته باشد؛ پیش از ثبت، با تقویم رسمی تطبیق دهید.</small>
      </div>
      <div className="row-btns"><button className="btn pri" disabled={!f.title.trim() || dates.length === 0} onClick={save}>ثبت</button><button className="btn" onClick={onCancel}>انصراف</button></div>
    </>
  );
}

function Editor({ ev, onDone, onCancel }: { ev: Ev; onDone: (msg: string) => void; onCancel: () => void }) {
  const [e, setE] = useState<Ev>({ ...ev, event_date: String(ev.event_date).slice(0, 10) });
  const [cats, setCats] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { clientFetch<any[]>("/categories").then((x) => setCats(x ?? [])); }, []);
  const setDate = (v: string) => { const d = new Date(v + "T12:00:00Z"); setE({ ...e, event_date: v, shamsi_label: shamsiLabel(d), hijri_label: hijriLabel(d) }); };
  return (
    <>
      <Notice msg={msg} ok={false} />
      <div className="grid2">
        <Field label="عنوان"><input value={e.title} onChange={(x) => setE({ ...e, title: x.target.value })} /></Field>
        <Field label="نوع مناسبت"><input value={e.occasion} onChange={(x) => setE({ ...e, occasion: x.target.value })} /></Field>
        <Field label="تاریخ (میلادی)" hint={`${e.shamsi_label} · ${e.hijri_label}`}><input type="date" dir="ltr" value={e.event_date} onChange={(x) => setDate(x.target.value)} /></Field>
        <Field label="دسته مرتبط">
          <select value={e.category_slug} onChange={(x) => setE({ ...e, category_slug: x.target.value })}><option value="">—</option>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
        </Field>
        <div className="full"><Field label="توضیح"><textarea rows={2} value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} /></Field></div>
      </div>
      <div className="row-btns">
        <button className="btn pri" disabled={!e.title.trim()} onClick={async () => { const r = await aPut(`/events/${e.id}`, { ...e, date: e.event_date }); if (r) onDone("ذخیره شد."); else setMsg("ذخیره ناموفق بود."); }}>ذخیره تغییرات</button>
        <button className="btn" onClick={onCancel}>انصراف</button>
      </div>
    </>
  );
}

export default function EventsAdmin() {
  const [past, setPast] = useState(false);
  const [edit, setEdit] = useState<Ev | null>(null);
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const close = useCallback(() => { setOpen(false); setEdit(null); }, []);
  const done = (m: string) => { setMsg(m); close(); setReload((n) => n + 1); };

  return (
    <>
      <Notice msg={!open ? msg : ""} />
      <FormDrawer open={open} onOpen={() => { setEdit(null); setMsg(""); setOpen(true); }} onClose={close} editing={!!edit}
        title={edit ? `ویرایش «${edit.title}»` : "مناسبت جدید"} addLabel="افزودن مناسبت">
        {edit ? <Editor key={edit.id} ev={edit} onDone={done} onCancel={close} /> : <Creator onDone={done} onCancel={close} />}
      </FormDrawer>
      <Section title={`مناسبت‌های ثبت‌شده${total !== null ? ` (${faNum(total)})` : ""}`} actions={<label className="chk"><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} /> نمایش همه (شامل گذشته)</label>}>
        <DataTable t="events" img="image_url" params={{ past: past ? 1 : undefined }} reload={reload} onTotal={setTotal} hide={["id"]} searchHint="جست‌وجو در عنوان، نوع یا توضیح…" empty="مناسبتی ثبت نشده است."
          render={{
            title: (e) => <span className="dt-title">{e.title}{e.description && <small>{e.description}</small>}</span>,
            occasion: (e) => e.occasion ? <span className="chip-s">{e.occasion}</span> : <span className="muted">—</span>,
          }}
          actions={(e) => <>
            <button className="btn sm" onClick={() => { setEdit(e as Ev); setMsg(""); setOpen(true); }}>ویرایش</button>
            <button className="btn sm ib-sq" title="ارسال اعلان" aria-label="ارسال اعلان" onClick={async () => { if (!confirm(`اعلان «${e.title}» همین حالا برای کاربران علاقه‌مند ارسال شود؟`)) return; const r = await aPost(`/events/${e.id}/notify`, { when: "" }); setMsg(r ? "ارسال اعلان آغاز شد." : "ارسال نشد (شاید در ۱۲ ساعت گذشته فرستاده شده)."); }}><Icon name="bell" size={14} /></button>
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={async () => { if (confirm(`«${e.title}» حذف شود؟`)) { await aDel(`/events/${e.id}`); setReload((n) => n + 1); } }}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
