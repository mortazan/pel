"use client";

// کاور اثر (کلیک روی تصویر = انتخاب از رسانه) و جایگزینی فشرده فایل اصلی، کنار هم در دسکتاپ
import { useRef, useState } from "react";
import { aPost, uploadError, uploadSrc, isLibRef, srcName } from "@/lib/admin";
import type { FileSrc } from "@/lib/admin";
import { LibraryPicker } from "./library/Picker";
import Icon from "@/components/Icon";

type Cover = { id: number; kind: string; url: string; active: boolean };
type Props = {
  id: string;
  m: { kind: string; cover_url?: string; covers?: Cover[] };
  onDone: (msg: string, ok: boolean) => void;
};

const fa = (n: number) => n.toLocaleString("fa-IR");
const mb = (b: number) => `${(b / 1048576).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} مگابایت`;

export default function CoverReplace({ id, m, onDone }: Props) {
  const isAudio = m.kind === "audio";
  const [pick, setPick] = useState<"" | "cover" | "file">("");
  const [busy, setBusy] = useState(false);
  const [repl, setRepl] = useState<FileSrc | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const old = (m.covers ?? []).filter((c) => c.url && c.url !== m.cover_url).slice(0, 12);

  async function setCover(url: string) {
    setBusy(true);
    const r = await aPost(`/media/${id}/covers`, { kind: m.kind, url });
    setBusy(false);
    onDone(r ? "کاور تغییر کرد." : "تغییر کاور ناموفق بود.", !!r);
  }
  async function restore(c: Cover) {
    setBusy(true);
    const r = await aPost(`/media/${id}/covers/${c.id}/restore`);
    setBusy(false);
    onDone(r ? "کاور بازگردانده شد." : "بازگردانی ناموفق بود.", !!r);
  }
  async function replace() {
    if (!repl) return;
    setPct(0);
    const r = await uploadSrc(`/media/replace?id=${id}`, new FormData(), repl, setPct);
    setPct(null);
    if (r.status === 200) { setRepl(null); if (fileRef.current) fileRef.current.value = ""; }
    onDone(r.status === 200 ? "فایل جایگزین شد و پردازش آغاز شد." : uploadError(r, "جایگزینی ناموفق بود."), r.status === 200);
  }
  const clear = () => { setRepl(null); if (fileRef.current) fileRef.current.value = ""; };

  return (
    <div className="cr-row">
      <section className="panel cr-card">
        <div className="cr-h"><h2>کاور</h2><small className="muted">برای تغییر، روی تصویر بزنید</small></div>
        <div className="cr-cover-w">
          <button type="button" className={`cr-cover ${isAudio ? "sq" : ""} ${busy ? "busy" : ""}`} onClick={() => setPick("cover")} disabled={busy} aria-label="انتخاب کاور از رسانه">
            {m.cover_url ? <img src={m.cover_url} alt="" /> : <span className="cr-ph"><Icon name="image" size={34} /><span>انتخاب کاور</span></span>}
            <span className="cr-ov"><Icon name="image" size={20} /><b>{m.cover_url ? "تغییر کاور" : "انتخاب کاور"}</b><small>از مدیریت رسانه</small></span>
            {busy && <span className="cr-spin"><span className="spin" /></span>}
          </button>
        </div>
        {old.length > 0 && (
          <div className="cr-old">
            <small className="muted">کاورهای قبلی · برای بازگردانی بزنید</small>
            <div className="cr-old-l">
              {old.map((c) => (
                <button key={c.id} type="button" className={`cr-old-i ${isAudio ? "sq" : ""}`} onClick={() => restore(c)} disabled={busy} title={`بازگردانی کاور #${fa(c.id)}`}>
                  <img src={c.url} alt="" loading="lazy" />
                  <span><Icon name="refresh" size={14} /></span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="panel cr-card">
        <div className="cr-h"><h2>جایگزینی فایل</h2><small className="muted">آدرس، آمار و لایک‌ها حفظ می‌شوند</small></div>
        <div className="cr-cover-w">
        <label className={`cr-drop big ${isAudio ? "sq" : ""} ${over ? "over" : ""} ${repl ? "has" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) setRepl(f); }}>
          <span className="cr-drop-ic"><Icon name="upload" size={20} /></span>
          {repl ? (
            <span className="cr-drop-t"><b>{srcName(repl)}</b><small>{isLibRef(repl) ? "از مدیریت رسانه" : mb((repl as File).size)}</small></span>
          ) : (
            <span className="cr-drop-t"><b>فایل را اینجا رها کنید یا بزنید</b><small>صوت یا ویدئو؛ پس از جایگزینی دوباره پردازش می‌شود</small></span>
          )}
          <input ref={fileRef} type="file" accept="audio/*,video/*,.mkv,.flac" disabled={pct !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) setRepl(f); }} />
          {repl && pct === null && <button type="button" className="cr-x" aria-label="لغو انتخاب" onClick={(e) => { e.preventDefault(); clear(); }}><Icon name="close" size={14} /></button>}
        </label>
        </div>
        {pct !== null && <div className="cr-prog" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /><span>{fa(Math.round(pct))}٪</span></div>}
        <div className="cr-act">
          <button type="button" className="btn sm" disabled={pct !== null} onClick={() => setPick("file")}><Icon name="folder" size={15} />از رسانه</button>
          <button type="button" className="btn sm pri" disabled={!repl || pct !== null} onClick={replace}><Icon name="refresh" size={15} />{pct !== null ? "در حال ارسال…" : "جایگزینی"}</button>
        </div>
      </section>

      {pick === "cover" && <LibraryPicker accept={["image"]} title="انتخاب کاور" onPick={(f) => { if (f[0]?.url) setCover(f[0].url); }} onClose={() => setPick("")} />}
      {pick === "file" && <LibraryPicker accept={["audio", "video"]} title="انتخاب فایل جایگزین" onPick={(f) => { if (f[0]) { setRepl({ lib: f[0].id, name: f[0].name + f[0].ext, kind: f[0].kind } as FileSrc); if (fileRef.current) fileRef.current.value = ""; } }} onClose={() => setPick("")} />}
    </div>
  );
}
