"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { aDel, aPost, aPut } from "@/lib/admin";
import { Field, Notice, Section } from "@/components/admin/ui";
import ImagePicker from "@/components/admin/ImagePicker";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

type Poet = { id?: number; slug: string; name: string; bio: string; avatar_url: string; era: string; born_year: number; died_year: number; works?: number };
const empty: Poet = { slug: "", name: "", bio: "", avatar_url: "", era: "", born_year: 0, died_year: 0 };
const fa = (n: number) => Number(n ?? 0).toLocaleString("fa-IR");

export default function PoetsAdmin() {
  const [reload, setReload] = useState(0);
  const [f, setF] = useState<Poet>(empty);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => { setOpen(false); setF(empty); }, []);
  const load = useCallback(() => setReload((n) => n + 1), []);
  const say = (t: string, ok = true) => { setMsg(t); setBad(!ok); };

  async function save() {
    const body = { ...f, born_year: Number(f.born_year) || 0, died_year: Number(f.died_year) || 0 };
    const r = f.id ? await aPut(`/poets/${f.id}`, body) : await aPost("/poets", body);
    say(r ? "ذخیره شد." : "ذخیره ناموفق بود (نام یا نشانی تکراری؟).", !!r);
    if (r) { setF(empty); setOpen(false); load(); }
  }

  return (
    <>
      <Notice msg={!open ? msg : ""} ok={!bad} />
      <FormDrawer open={open} onOpen={() => { setF(empty); setMsg(""); setOpen(true); }} onClose={close} editing={!!f.id}
        title={f.id ? `ویرایش «${f.name}»` : "شاعر جدید"} addLabel="افزودن شاعر">
        <Notice msg={msg} ok={!bad} />
        <div className="grid2">
          <Field label="نام"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="نشانی (slug)" hint="خالی بماند، خودکار از نام ساخته می‌شود."><input dir="ltr" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
          <Field label="دوره (مثلاً معاصر، قرن ۱۰)"><input value={f.era} onChange={(e) => setF({ ...f, era: e.target.value })} /></Field>
          <ImagePicker value={f.avatar_url} onChange={(avatar_url) => setF((cur) => ({ ...cur, avatar_url }))} />
          <Field label="سال تولد (شمسی؛ ۰ = نامشخص)"><input type="number" dir="ltr" value={f.born_year} onChange={(e) => setF({ ...f, born_year: +e.target.value })} /></Field>
          <Field label="سال وفات (۰ = زنده یا نامشخص)"><input type="number" dir="ltr" value={f.died_year} onChange={(e) => setF({ ...f, died_year: +e.target.value })} /></Field>
          <div className="full"><Field label="زندگی‌نامه کوتاه"><textarea rows={4} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field></div>
        </div>
        <div className="row-btns">
          <button className="btn pri" disabled={!f.name.trim()} onClick={save}>{f.id ? "ذخیره تغییرات" : "افزودن"}</button>
          <button className="btn" onClick={close}>انصراف</button>
        </div>
      </FormDrawer>

      <Section title="شاعران" actions={
        <button className="btn" onClick={async () => {
          if (!confirm("از روی نام‌های شاعر در متن‌ها، شاعر ساخته و متن‌ها وصل شوند؟")) return;
          const r = await aPost<{ created: number; linked: number }>("/poets/import");
          say(r ? `${fa(r.created)} شاعر ساخته و ${fa(r.linked)} متن وصل شد.` : "ناموفق بود.", !!r); load();
        }}>ساخت خودکار از متن‌ها</button>}>
        <p className="muted">شاعر (یا شاعران) هر اثر را در صفحه ویرایش همان اثر، بخش «دسته‌بندی اثر» انتخاب کنید.</p>
        <DataTable t="poets" img="avatar_url" round reload={reload} searchHint="جست‌وجو در شاعران…" empty="شاعری ثبت نشده است." hide={["id"]}
          render={{ name: (p) => <span className="dt-title">{p.name}</span> }}
          actions={(p) => <>
            <button className="btn sm" onClick={() => { setF(p as Poet); setMsg(""); setOpen(true); }}>ویرایش</button>
            <Link className="btn sm ib-sq" href={`/admin/profiles?type=poet&id=${p.id}`} title="صفحه اختصاصی" aria-label="صفحه اختصاصی"><Icon name="star" size={14} /></Link>
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={async () => { if (confirm(`«${p.name}» حذف شود؟ متن‌ها حفظ می‌شوند.`)) { await aDel(`/poets/${p.id}`); load(); } }}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
