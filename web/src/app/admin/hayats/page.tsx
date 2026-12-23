"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { aDel, aPost, aPut } from "@/lib/admin";
import { Field, Notice, Section } from "@/components/admin/ui";
import ImagePicker from "@/components/admin/ImagePicker";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

const LINKS: [string, string][] = [["telegram", "تلگرام"], ["instagram", "اینستاگرام"], ["eitaa", "ایتا"], ["bale", "بله"], ["rubika", "روبیکا"], ["aparat", "آپارات"], ["youtube", "یوتیوب"], ["website", "وب‌سایت"]];
type H = { id?: number; slug: string; name: string; city: string; description: string; avatar_url: string; cover_url: string; schedule: string; address: string; links: Record<string, string>; works?: number };
const empty: H = { slug: "", name: "", city: "", description: "", avatar_url: "", cover_url: "", schedule: "", address: "", links: {} };

export default function HayatsAdmin() {
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [f, setF] = useState<H>(empty);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => setReload((n) => n + 1), []);
  const close = useCallback(() => { setOpen(false); setF(empty); }, []);

  async function save() {
    const r = f.id ? await aPut(`/hayats/${f.id}`, f) : await aPost("/hayats", f);
    setBad(!r); setMsg(r ? "ذخیره شد." : "ذخیره ناموفق بود. پیوندها و تصاویر باید با http:// یا https:// شروع شوند و نشانی تکراری نباشد.");
    if (r) { setF(empty); setOpen(false); load(); }
  }
  const setLink = (k: string, v: string) => setF({ ...f, links: { ...f.links, [k]: v } });

  return (
    <>
      <Notice msg={!open ? msg : ""} ok={!bad} />
      <FormDrawer open={open} onOpen={() => { setF(empty); setMsg(""); setOpen(true); }} onClose={close} editing={!!f.id}
        title={f.id ? `ویرایش «${f.name}»` : "هیئت جدید"} addLabel="افزودن هیئت">
        <Notice msg={msg} ok={!bad} />
        <div className="grid2">
          <Field label="نام هیئت"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="نشانی (slug)" hint="خالی بماند، خودکار ساخته می‌شود."><input dir="ltr" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
          <Field label="شهر"><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
          <Field label="زمان برگزاری (مثلاً پنجشنبه‌شب‌ها ساعت ۲۰)"><input value={f.schedule} onChange={(e) => setF({ ...f, schedule: e.target.value })} /></Field>
          <ImagePicker value={f.avatar_url} onChange={(avatar_url) => setF((cur) => ({ ...cur, avatar_url }))} />
          <Field label="آدرس تصویر سربرگ"><input dir="ltr" value={f.cover_url} onChange={(e) => setF({ ...f, cover_url: e.target.value })} /></Field>
          <Field label="نشانی محل"><input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="تلفن"><input dir="ltr" inputMode="tel" value={f.links.phone ?? ""} onChange={(e) => setLink("phone", e.target.value)} /></Field>
          <div className="full"><Field label="معرفی"><textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          {LINKS.map(([k, l]) => <Field key={k} label={`${l} (آدرس کامل)`}><input dir="ltr" placeholder="https://" value={f.links[k] ?? ""} onChange={(e) => setLink(k, e.target.value)} /></Field>)}
        </div>
        <div className="row-btns">
          <button className="btn pri" disabled={!f.name.trim()} onClick={save}>{f.id ? "ذخیره تغییرات" : "افزودن"}</button>
          <button className="btn" onClick={close}>انصراف</button>
        </div>
      </FormDrawer>

      <Section title={`هیئت‌ها${total !== null ? ` (${total.toLocaleString("fa-IR")})` : ""}`}>
        <p className="muted">برای وصل کردن اثر به هیئت، از صفحه ویرایش همان اثر استفاده کنید.</p>
        <DataTable t="hayats" img="avatar_url" round reload={reload} onTotal={setTotal} hide={["id"]} searchHint="جست‌وجو در نام، شهر یا زمان برگزاری…" empty="هیئتی ثبت نشده است."
          render={{ name: (h) => <span className="dt-title">{h.name}<small dir="ltr">{h.slug}</small></span> }}
          actions={(h) => <>
            <button className="btn sm" onClick={() => { setF({ ...(h as H), links: h.links ?? {} }); setMsg(""); setOpen(true); }}>ویرایش</button>
            <Link className="btn sm ib-sq" href={`/admin/profiles?type=hayat&id=${h.id}`} title="صفحه اختصاصی" aria-label="صفحه اختصاصی"><Icon name="star" size={14} /></Link>
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={async () => { if (confirm(`«${h.name}» حذف شود؟ آثار حفظ می‌شوند.`)) { await aDel(`/hayats/${h.id}`); load(); } }}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
