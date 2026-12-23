"use client";

import { useCallback, useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { aDel, aPost, aPut } from "@/lib/admin";
import { Field, Notice, Section } from "@/components/admin/ui";
import ImagePicker from "@/components/admin/ImagePicker";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

const slugify = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
// مداحان، سخنرانان، مناسبت‌ها، سبک‌ها و موضوعات سخنرانی هر کدام بخش مدیریت مستقل دارند
const OWN = ["occasion", "style", "speech_topic"];

type Item = { id: number; name: string; slug: string; kind?: string; parent_id?: number; image_url?: string };
type Form = { id?: number; name: string; slug: string; kind: string; parent_id: number; image: string };
const empty: Form = { name: "", slug: "", kind: "topic", parent_id: 0, image: "" };

export default function People() {
  const [roots, setRoots] = useState<Item[]>([]);
  const [f, setF] = useState<Form>(empty);
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [msg, setMsg] = useState({ t: "", ok: true });

  const load = useCallback(async () => {
    const all = (await clientFetch<Item[]>("/categories")) ?? [];
    setRoots(all.filter((c) => !OWN.includes(c.kind ?? "") && !c.parent_id));
    setReload((n) => n + 1);
  }, []);
  useEffect(() => { load(); }, [load]);
  const close = useCallback(() => { setOpen(false); setF(empty); }, []);

  async function save() {
    const body = { name: f.name.trim(), slug: f.slug.trim() || slugify(f.name), kind: f.kind || "topic", parent_id: f.parent_id || null, image_url: f.image };
    const r = f.id ? await aPut(`/categories/${f.id}`, body) : await aPost("/categories", body);
    setMsg(r ? { t: "ذخیره شد.", ok: true } : { t: "ذخیره ناموفق بود (نشانی تکراری است؟).", ok: false });
    if (r) { close(); load(); }
  }
  async function del(it: Item) {
    if (!confirm(`«${it.name}» حذف شود؟ آثار حفظ می‌شوند.`)) return;
    await aDel(`/categories/${it.id}`); load();
  }

  return (
    <>
      <Notice msg={!open ? msg.t : ""} ok={msg.ok} />
      <FormDrawer open={open} onOpen={() => { setF(empty); setMsg({ t: "", ok: true }); setOpen(true); }} onClose={close} editing={!!f.id}
        title={f.id ? `ویرایش «${f.name}»` : "دسته جدید"} addLabel="افزودن دسته">
        <Notice msg={msg.t} ok={msg.ok} />
        <div className="grid2">
          <Field label="نام"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: f.id ? f.slug : slugify(e.target.value) })} /></Field>
          <Field label="نشانی (slug)" hint="خالی بماند، خودکار از نام ساخته می‌شود."><input dir="ltr" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
          <Field label="گروه مادر">
            <select value={f.parent_id} onChange={(e) => setF({ ...f, parent_id: Number(e.target.value) })}>
              <option value={0}>— بدون والد —</option>
              {roots.filter((r) => r.id !== f.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <ImagePicker value={f.image} onChange={(image) => setF((cur) => ({ ...cur, image }))} />
        </div>
        <div className="row-btns">
          <button className="btn pri" disabled={!f.name.trim()} onClick={save}>{f.id ? "ذخیره تغییرات" : "افزودن"}</button>
          <button className="btn" onClick={close}>انصراف</button>
        </div>
      </FormDrawer>

      <Section title={`سایر دسته‌ها${total !== null ? ` (${total.toLocaleString("fa-IR")})` : ""}`}>
        <DataTable t="cats" img="image_url" reload={reload} onTotal={setTotal} hide={["id"]} searchHint="جست‌وجو در دسته‌ها…" empty="دسته‌ای ثبت نشده است."
          render={{
            name: (it) => <span className="dt-title">{it.parent_id ? <span className="muted">↳ {it.name}</span> : it.name}</span>,
            slug: (it) => <span dir="ltr" className="muted">{it.slug}</span>,
          }}
          actions={(it) => <>
            <button className="btn sm" onClick={() => { setF({ id: it.id, name: it.name, slug: it.slug, kind: it.kind || "topic", parent_id: it.parent_id || 0, image: it.image_url || "" }); setMsg({ t: "", ok: true }); setOpen(true); }}>ویرایش</button>
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={() => del(it as Item)}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
