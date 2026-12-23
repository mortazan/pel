"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { aDel, aPost, aPut } from "@/lib/admin";
import { faNum, HIJRI_MONTHS } from "@/lib/calendar";
import HijriToday from "@/components/admin/HijriToday";
import { Field, Notice, Section } from "@/components/admin/ui";
import ImagePicker from "@/components/admin/ImagePicker";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

type Item = { id: number; name: string; slug: string; kind?: string; role?: string; parent_id?: number; avatar_url?: string; image_url?: string; hijri_month?: number; hijri_day?: number };
type Props = {
  title: string; one: string; page?: string; parentLabel?: string; hint?: string;
} & ({ role: "madah" | "sokhanran"; kind?: undefined } | { kind: string; role?: undefined });
type Form = { id?: number; name: string; slug: string; image: string; parent_id: number; month: number; day: number };
const empty: Form = { name: "", slug: "", image: "", parent_id: 0, month: 0, day: 0 };
const hijriText = (m?: number, d?: number) => (m ? `${d ? `${faNum(d)} ` : "کل "}${HIJRI_MONTHS[m - 1]}` : "بدون تاریخ");

// مدیریت مستقل یک گروه: مداحان، سخنرانان، مناسبت‌ها، سبک‌ها یا موضوعات سخنرانی
export default function EntityAdmin({ title, one, page, parentLabel, hint, role, kind }: Props) {
  const path = role ? "artists" : "categories";
  const [rows, setRows] = useState<Item[]>([]);
  const [f, setF] = useState<Form>(empty);
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ t: string; ok: boolean }>({ t: "", ok: true });
  const [open, setOpen] = useState(false);
  const close = useCallback(() => { setOpen(false); setF(empty); }, []);

  const load = useCallback(async () => {
    const all = (await clientFetch<Item[]>(`/${path}`)) ?? [];
    setRows(all.filter((x) => (role ? x.role === role : x.kind === kind)));
    setReload((n) => n + 1);
  }, [path, role, kind]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    const body = role
      ? { name: f.name.trim(), slug: f.slug.trim(), role, avatar_url: f.image }
      : { name: f.name.trim(), slug: f.slug.trim(), kind, parent_id: f.parent_id || null, image_url: f.image, ...(kind === "occasion" ? { hijri_month: f.month, hijri_day: f.month ? f.day : 0 } : {}) };
    // هنگام ویرایش، نشانی خالی مجاز نیست
    if (f.id && !body.slug) return setMsg({ t: "نشانی (slug) را وارد کنید.", ok: false });
    const r = f.id ? await aPut(`/${path}/${f.id}`, body) : await aPost(`/${path}`, body);
    setMsg(r ? { t: "ذخیره شد.", ok: true } : { t: "ذخیره ناموفق بود (نشانی تکراری است؟).", ok: false });
    if (r) { setF(empty); setOpen(false); load(); }
  }
  async function del(it: Item) {
    if (!confirm(`«${it.name}» حذف شود؟ آثار حفظ می‌شوند.`)) return;
    await aDel(`/${path}/${it.id}`); load();
  }

  // اگر نامی در گروه اشتباه ثبت شده باشد؛ آثارش همراهش منتقل می‌شوند
  const other = role === "madah" ? { role: "sokhanran", label: "سخنرانان" } : { role: "madah", label: "مداحان" };
  async function move(it: Item) {
    if (!confirm(`«${it.name}» به ${other.label} منتقل شود؟`)) return;
    const r = await aPut(`/artists/${it.id}`, { name: it.name, slug: it.slug, role: other.role });
    setMsg(r ? { t: `به ${other.label} منتقل شد.`, ok: true } : { t: "انتقال ناموفق بود.", ok: false });
    if (r) load();
  }

  const edit = (it: Item) => {
    setF({ id: it.id, name: it.name, slug: it.slug, image: it.avatar_url || it.image_url || "", parent_id: it.parent_id ?? 0, month: it.hijri_month ?? 0, day: it.hijri_day ?? 0 });
    setMsg({ t: "", ok: true });
    setOpen(true);
  };
  return (
    <>
      {kind === "occasion" && <HijriToday />}
      <Notice msg={!open ? msg.t : ""} ok={msg.ok} />
      <FormDrawer open={open} onOpen={() => { setF(empty); setMsg({ t: "", ok: true }); setOpen(true); }} onClose={close} editing={!!f.id}
        title={f.id ? `ویرایش «${f.name}»` : `${one} جدید`} addLabel={`افزودن ${one}`}>
        <Notice msg={msg.t} ok={msg.ok} />
        <div className="grid2">
          <Field label="نام"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="نشانی (slug)" hint="خالی بماند، خودکار از نام ساخته می‌شود."><input dir="ltr" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
          {parentLabel && (
            <Field label={parentLabel}>
              <select value={f.parent_id} onChange={(e) => setF({ ...f, parent_id: Number(e.target.value) })}>
                <option value={0}>— هیچ‌کدام —</option>
                {rows.filter((r) => !r.parent_id && r.id !== f.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
          )}
          {kind === "occasion" && (
            <>
              <Field label="ماه قمری">
                <select value={f.month} onChange={(e) => setF({ ...f, month: Number(e.target.value) })}>
                  <option value={0}>— بدون تاریخ —</option>
                  {HIJRI_MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
                </select>
              </Field>
              <Field label="روز" hint="برای کل ماه، «کل ماه» را انتخاب کنید.">
                <select value={f.day} disabled={!f.month} onChange={(e) => setF({ ...f, day: Number(e.target.value) })}>
                  <option value={0}>کل ماه</option>
                  {Array.from({ length: 30 }, (_, i) => <option key={i + 1} value={i + 1}>{faNum(i + 1)}</option>)}
                </select>
              </Field>
            </>
          )}
          <ImagePicker value={f.image} onChange={(image) => setF((cur) => ({ ...cur, image }))} />
        </div>
        <div className="row-btns">
          <button className="btn pri" disabled={!f.name.trim()} onClick={save}>{f.id ? "ذخیره تغییرات" : "افزودن"}</button>
          <button className="btn" onClick={close}>انصراف</button>
        </div>
      </FormDrawer>

      <Section title={`${title} (${(total ?? rows.length).toLocaleString("fa-IR")})`} actions={page && <a className="btn" href={page} target="_blank">مشاهده در سایت</a>}>
        {hint && <p className="muted">{hint}</p>}
        <DataTable t={role ? "artists" : "categories"} params={role ? { role } : { kind }} img={role ? "avatar_url" : "image_url"} round={!!role}
          reload={reload} onTotal={setTotal} searchHint={`جست‌وجو در ${title}…`} empty="هنوز موردی ثبت نشده است."
          hide={["id", ...(kind === "occasion" ? ["hijri_day"] : ["hijri_month", "hijri_day"]), ...(parentLabel ? [] : ["parent"])]}
          render={{
            name: (it) => <span className="dt-title">{it.name}</span>,
            hijri_month: (it) => <span className="muted">{hijriText(it.hijri_month, it.hijri_day)}</span>,
            parent: (it) => it.parent || <span className="muted">—</span>,
          }}
          actions={(it) => <>
            <button className="btn sm" onClick={() => edit(it as Item)}>ویرایش</button>
            {role && <Link className="btn sm ib-sq" href={`/admin/profiles?type=artist&id=${it.id}`} title="صفحه اختصاصی" aria-label="صفحه اختصاصی"><Icon name="star" size={14} /></Link>}
            {role && <button className="btn sm" onClick={() => move(it as Item)}>انتقال به {other.label}</button>}
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={() => del(it as Item)}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
