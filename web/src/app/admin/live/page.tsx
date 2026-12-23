"use client";

import { useCallback, useEffect, useState } from "react";
import { aGet, aPost, aPut } from "@/lib/admin";
import { Field, Notice, Section } from "@/components/admin/ui";

export default function LiveAdmin() {
  const [rows, setRows] = useState<any[]>([]);
  const [f, setF] = useState({ slug: "", name: "", kind: "live" });
  const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState<Record<string, any>>({});
  const load = useCallback(() => aGet<any[]>("/channels").then((d) => setRows(d ?? [])), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const host = typeof window !== "undefined" ? window.location.hostname : "your-domain";

  async function create() {
    const r = await aPost("/channels", f);
    setMsg(r ? "کانال ساخته شد." : "ساخت ناموفق بود (slug تکراری؟)");
    if (r) { setF({ slug: "", name: "", kind: "live" }); load(); }
  }

  return (
    <>
      <Section title="کانال جدید">
        <Notice msg={msg} />
        <div className="inline">
          <input dir="ltr" placeholder="slug (مثلاً heyat-1)" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} />
          <input placeholder="نام کانال" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="live">پخش زنده</option><option value="radio">رادیو</option></select>
          <button className="btn pri" disabled={!f.slug || !f.name} onClick={create}>ساخت</button>
        </div>
      </Section>
      {rows.map((c) => {
        const e = edit[c.slug] ?? {};
        return (
          <Section key={c.slug} title={c.name} actions={<span className={`badge b-${c.status === "live" ? "published" : "draft"}`}>{c.status === "live" ? "زنده" : "آفلاین"}</span>}>
            {c.kind === "live" && (
              <Field label="آدرس ارسال در OBS (Server + Stream Key)" hint="کلید را محرمانه نگه دارید.">
                <input dir="ltr" readOnly value={`rtmp://${host}/live/${c.play_id}?secret=${c.stream_key}`} onFocus={(ev) => ev.currentTarget.select()} />
              </Field>
            )}
            <div className="grid2">
              <Field label="برنامه در حال اجرا"><input defaultValue={c.title_now} onChange={(ev) => setEdit({ ...edit, [c.slug]: { ...e, title_now: ev.target.value } })} /></Field>
              <Field label="برنامه بعدی"><input defaultValue={c.next_title} onChange={(ev) => setEdit({ ...edit, [c.slug]: { ...e, next_title: ev.target.value } })} /></Field>
              <Field label="زمان برنامه بعدی"><input type="datetime-local" dir="ltr" onChange={(ev) => setEdit({ ...edit, [c.slug]: { ...e, next_at: ev.target.value ? new Date(ev.target.value).toISOString() : undefined } })} /></Field>
              <Field label="اطلاعیه"><textarea rows={2} defaultValue={c.announcement} onChange={(ev) => setEdit({ ...edit, [c.slug]: { ...e, announcement: ev.target.value } })} /></Field>
            </div>
            <button className="btn pri" onClick={async () => { const r = await aPut(`/channels/${c.slug}`, e); setMsg(r ? "ذخیره شد." : "ذخیره ناموفق بود."); load(); }}>ذخیره</button>
          </Section>
        );
      })}
    </>
  );
}
