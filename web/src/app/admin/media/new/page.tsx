"use client";

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { aPut, uploadSrc, uploadError, isLibRef } from "@/lib/admin";
import type { FileSrc } from "@/lib/admin";
import { LibraryButton } from "@/components/admin/library/Picker";
import type { LibFile } from "@/components/admin/library/api";
import { filePath, SLOTS } from "@/components/admin/MediaFiles";
import { Field, Notice } from "@/components/admin/ui";
import Icon from "@/components/Icon";
import TermsPicker, { emptyTerms, Terms } from "@/components/admin/TermsPicker";

export default function NewMedia() {
  const r = useRouter();
  const [terms, setTerms] = useState<Terms>(emptyTerms);
  const [pct, setPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [dup, setDup] = useState(false);
  const [kind, setKind] = useState("audio");
  const [variant, setVariant] = useState("edited");
  const [extra, setExtra] = useState<Record<string, FileSrc>>({});
  const [step, setStep] = useState("");
  const [main, setMain] = useState<FileSrc | null>(null);
  const mainIn = useRef<HTMLInputElement>(null);
  const ref = (f: LibFile): FileSrc => ({ lib: f.id, name: f.name + f.ext, kind: f.kind });
  const slots = SLOTS.filter((s) => !(s.role === kind && s.variant === variant));
  const force = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!main) { setMsg("فایل اصلی را از رایانه یا «مدیریت رسانه» انتخاب کنید."); return; }
    const fd = new FormData(e.currentTarget);
    fd.delete("file");
    fd.set("terms", JSON.stringify(terms));
    if (force.current) fd.set("force", "1");
    force.current = false;
    setStep("");
    setBusy(true); setMsg(""); setPct(0); setDup(false);
    const res = await uploadSrc("/media", fd, main, setPct);
    if (res.status === 200 && res.data?.id) {
      const id = res.data.id;
      if (variant !== "edited") await aPut(`/media/${id}/variant`, { variant });
      // فایل‌های تکمیلی پس از ساخته شدن اثر، یکی‌یکی آپلود می‌شوند
      const failed: string[] = [];
      for (const s of slots) {
        const f = extra[`${s.role}-${s.variant}`];
        if (!f) continue;
        setStep(s.title); setPct(0);
        const up = await uploadSrc(filePath(id, s.role, s.variant), new FormData(), f, setPct);
        if (up.status !== 200) failed.push(`${s.title}: ${uploadError(up)}`);
      }
      if (failed.length) alert(`اثر ساخته شد، اما این فایل‌ها آپلود نشدند و می‌توانید از صفحه اثر دوباره بیفزایید:\n${failed.join("\n")}`);
      r.push(`/admin/media/${id}`);
      return;
    }
    setBusy(false);
    if (res.status === 409) { setDup(true); setMsg(`این فایل قبلاً بارگذاری شده است (${res.data?.existing_slug}).`); return; }
    setMsg(uploadError(res));
  }

  return (
    <form ref={formRef} className="wiz" onSubmit={submit}>
      <header className="wiz-h">
        <span className="tile-ic t-gold"><Icon name="upload" size={22} /></span>
        <div><h1>آپلود اثر جدید</h1><p className="muted">بعد از آپلود، کیفیت‌های مختلف ساخته می‌شود و اثر «پیش‌نویس» می‌ماند تا بازبینی و منتشرش کنید.</p></div>
      </header>

      <fieldset className="step">
        <legend><b>۱</b>فایل اصلی</legend>
        <div className="seg" role="radiogroup" aria-label="نوع اثر">
          <button type="button" role="radio" aria-checked={kind === "audio"} className={kind === "audio" ? "on" : ""} onClick={() => setKind("audio")}><Icon name="audio" size={16} />صوت</button>
          <button type="button" role="radio" aria-checked={kind === "video"} className={kind === "video" ? "on" : ""} onClick={() => setKind("video")}><Icon name="video" size={16} />ویدئو</button>
        </div>
        <input type="hidden" name="kind" value={kind} />
        <div className="src-pick">
          <label className={`drop ${main ? "has" : ""}`}>
            <Icon name={main ? "check" : "upload"} size={24} />
            <span>{main ? (isLibRef(main) ? `از رسانه: ${main.name}` : main.name) : "فایل را انتخاب کنید (MP3، WAV، M4A، MP4، MKV، …)"}</span>
            <input ref={mainIn} name="file" type="file" accept="audio/*,video/*,.mkv,.flac" onChange={(e) => { const f = e.target.files?.[0]; setMain(f ?? null); if (f) setKind(f.type.startsWith("video") || /\.(mp4|mkv|mov|webm)$/i.test(f.name) ? "video" : "audio"); }} />
          </label>
          <LibraryButton accept={["audio", "video"]} label="انتخاب از مدیریت رسانه" onPick={(x) => { if (!x[0]) return; setMain(ref(x[0])); setKind(x[0].kind === "video" ? "video" : "audio"); if (mainIn.current) mainIn.current.value = ""; }} />
        </div>
        <Field label="نسخه این فایل">
          <select value={variant} onChange={(e) => setVariant(e.target.value)}><option value="edited">تدوین‌شده</option><option value="original">اصلی (خام)</option></select>
        </Field>
      </fieldset>

      <fieldset className="step">
        <legend><b>۲</b>اطلاعات</legend>
        <Field label="عنوان"><input name="title" required placeholder="مثلاً: زمینه «یا حسین» — شب اول محرم" /></Field>
        <Field label="توضیحات" hint="اختیاری؛ بعداً هم قابل ویرایش است."><textarea name="description" rows={4} /></Field>
      </fieldset>

      <fieldset className="step">
        <legend><b>۳</b>فایل‌های تکمیلی <small>(اختیاری)</small></legend>
        <p className="muted">صوت، ویدئو، ریلز و نسخه‌های دیگر همین اثر. بعداً هم از صفحه ویرایش اثر قابل افزودن است.</p>
        <div className="mf-grid">
          {slots.map((s) => {
            const key = `${s.role}-${s.variant}`;
            const f = extra[key];
            return (
              <div key={key} className={`mf pick ${f ? "has" : ""}`}>
                <b>{s.title}</b>
                <small className="muted">{f ? (isLibRef(f) ? `از رسانه: ${f.name}` : f.name) : s.hint}</small>
                <div className="mf-act">
                  <label className={`btn sm ${f ? "" : "pri"}`}>{f ? "تغییر فایل" : "از رایانه"}
                    <input type="file" accept={s.accept} hidden disabled={busy} onChange={(e) => {
                      const file = e.target.files?.[0];
                      setExtra((c) => { const n = { ...c }; if (file) n[key] = file; else delete n[key]; return n; });
                      e.target.value = "";
                    }} />
                  </label>
                  <LibraryButton className="btn sm" label="از رسانه" disabled={busy} accept={s.role === "audio" ? ["audio", "video"] : ["video"]}
                    onPick={(x) => x[0] && setExtra((c) => ({ ...c, [key]: ref(x[0]) }))} />
                  {f && <button type="button" className="btn sm danger" onClick={() => setExtra((c) => { const n = { ...c }; delete n[key]; return n; })}>حذف</button>}
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="step">
        <legend><b>۴</b>دسته‌بندی <small>(اختیاری، چندتایی)</small></legend>
        <TermsPicker value={terms} onChange={setTerms} />
      </fieldset>

      <div className="wiz-foot">
        {busy && <progress value={pct} max={100} style={{ width: "100%" }} aria-label="پیشرفت آپلود" />}
        <Notice msg={msg} ok={false} />
        <div className="row-btns">
          <button className="btn pri" disabled={busy}><Icon name="upload" size={16} />{busy ? `در حال آپلود${step ? ` ${step}` : ""}… ${pct.toLocaleString("fa-IR")}٪` : "آپلود و شروع پردازش"}</button>
          {dup && <button type="button" className="btn" onClick={() => { force.current = true; formRef.current?.requestSubmit(); }}>با این حال دوباره آپلود کن</button>}
        </div>
      </div>
    </form>
  );
}
