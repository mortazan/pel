"use client";

import { useCallback, useState } from "react";
import { aDel, aGet, aPost, aPut } from "@/lib/admin";
import { Field, Notice, Section } from "@/components/admin/ui";
import DataTable, { GRP_FA } from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

type Tag = { id: number; slug: string; name: string; grp: string; aliases: string; featured: boolean; works: number };
const GROUPS = Object.entries(GRP_FA);
type Form = { id?: number; name: string; grp: string; aliases: string; featured: boolean };
const empty: Form = { name: "", grp: "topic", aliases: "", featured: false };

export default function AdminTags() {
  const [f, setF] = useState<Form>(empty);
  const [open, setOpen] = useState(false);
  const [grp, setGrp] = useState("");
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [merge, setMerge] = useState<{ from: Tag; to: string; opts: { id: number; name: string }[] } | null>(null);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(true);
  const say = (t: string, good = true) => { setMsg(t); setOk(good); };
  const load = useCallback(() => setReload((n) => n + 1), []);
  const close = useCallback(() => { setOpen(false); setF(empty); }, []);

  const split = (s: string) => s.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
  const save = async () => {
    const body = { name: f.name, grp: f.grp, aliases: split(f.aliases), featured: f.featured };
    const r = f.id ? await aPut(`/tags/${f.id}`, body) : await aPost("/tags", body);
    if (r) { say(f.id ? "ذخیره شد؛ جست‌وجو چند لحظه بعد به‌روز می‌شود." : "برچسب ساخته شد."); close(); load(); }
    else say(f.id ? "ذخیره ناموفق بود." : "ساخت ناموفق بود؛ شاید نام تکراری است.", false);
  };
  const del = async (t: Tag) => {
    if (!confirm(`برچسب «${t.name}» از ${Number(t.works).toLocaleString("fa-IR")} اثر حذف شود؟`)) return;
    const r = await aDel(`/tags/${t.id}`); say(r ? "حذف شد." : "حذف ناموفق بود.", !!r); load();
  };
  const startMerge = async (t: Tag) => {
    const all = (await aGet<{ id: number; name: string }[]>("/tags?q=")) ?? [];
    setMerge({ from: t, to: "", opts: all.filter((x) => x.id !== t.id) });
  };
  const doMerge = async () => {
    if (!merge?.to) return;
    const r = await aPost("/tags/merge", { from: merge.from.id, to: Number(merge.to) });
    say(r ? "ادغام شد." : "ادغام ناموفق بود.", !!r); setMerge(null); load();
  };

  return (
    <>
      <Notice msg={!open ? msg : ""} ok={ok} />
      <FormDrawer open={open} onOpen={() => { setF(empty); setMsg(""); setOpen(true); }} onClose={close} editing={!!f.id}
        title={f.id ? `ویرایش برچسب «${f.name}»` : "برچسب جدید"} addLabel="افزودن برچسب">
        <Notice msg={msg} ok={ok} />
        <div className="grid2">
          <Field label="نام"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={40} /></Field>
          <Field label="گروه"><select value={f.grp} onChange={(e) => setF({ ...f, grp: e.target.value })}>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <div className="full"><Field label="نام‌های هم‌معنی" hint="با ویرگول جدا کنید؛ جست‌وجوی هر کدام همین برچسب را پیدا می‌کند"><input value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field></div>
          <label className="chk"><input type="checkbox" checked={f.featured} onChange={(e) => setF({ ...f, featured: e.target.checked })} /> نمایش در صفحه اصلی</label>
        </div>
        <div className="row-btns">
          <button className="btn pri" disabled={!f.name.trim()} onClick={save}>{f.id ? "ذخیره تغییرات" : "افزودن"}</button>
          <button className="btn" onClick={close}>انصراف</button>
        </div>
      </FormDrawer>

      {merge && (
        <section className="panel fdw-merge">
          <b>ادغام «{merge.from.name}» در برچسب دیگر</b>
          <div className="inline">
            <select value={merge.to} onChange={(e) => setMerge({ ...merge, to: e.target.value })} aria-label="ادغام در">
              <option value="">برچسب مقصد…</option>
              {merge.opts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button className="btn pri" disabled={!merge.to} onClick={doMerge}>ادغام</button>
            <button className="btn" onClick={() => setMerge(null)}>لغو</button>
          </div>
        </section>
      )}

      <Section title={`همه برچسب‌ها${total !== null ? ` (${total.toLocaleString("fa-IR")})` : ""}`}>
        <DataTable t="tags" img="cover_url" params={{ grp }} reload={reload} onTotal={setTotal} hide={["id"]} searchHint="جست‌وجو در نام یا هم‌معنی‌ها…"
          empty="برچسبی نیست. با کلید «افزودن برچسب» یا از صفحه ویرایش هر اثر بسازید."
          toolbar={<select value={grp} onChange={(e) => setGrp(e.target.value)} aria-label="گروه"><option value="">همه گروه‌ها</option>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          render={{
            name: (t) => <span className="dt-title">{t.featured && <i className="dt-star" aria-label="صفحه اصلی">★</i>}{t.name}</span>,
            featured: (t) => t.featured ? <span className="badge b-published">بله</span> : <span className="muted">—</span>,
            aliases: (t) => <span className="muted dt-clip">{t.aliases || "—"}</span>,
          }}
          actions={(t) => <>
            <button className="btn sm" onClick={() => { setF({ id: t.id, name: t.name, grp: t.grp, aliases: t.aliases ?? "", featured: !!t.featured }); setMsg(""); setOpen(true); }}>ویرایش</button>
            <button className="btn sm" onClick={() => startMerge(t as Tag)}>ادغام</button>
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={() => del(t as Tag)}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
