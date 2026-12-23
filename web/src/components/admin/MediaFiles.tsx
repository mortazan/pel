"use client";

// فایل‌های یک اثر: صوت و ویدئو (هر کدام تدوین‌شده و اصلی) و ریلز
import { useCallback, useEffect, useState } from "react";
import { aDel, aGet, aPut, uploadSrc, uploadError } from "@/lib/admin";
import type { FileSrc } from "@/lib/admin";
import { LibraryButton } from "./library/Picker";
import { Notice, Section } from "./ui";
import Icon from "@/components/Icon";
import { fmtDur } from "@/lib/format";

export type Role = "audio" | "video" | "reel";
export type Variant = "edited" | "original";
export const SLOTS: { role: Role; variant: Variant; title: string; hint: string; accept: string }[] = [
  { role: "audio", variant: "edited", title: "صوت تدوین‌شده", hint: "فایل صوتی (یا ویدئویی که صدایش برداشته شود)", accept: "audio/*,video/*,.mkv,.flac" },
  { role: "audio", variant: "original", title: "صوت اصلی", hint: "ضبط خام و بدون تدوین", accept: "audio/*,video/*,.mkv,.flac" },
  { role: "video", variant: "edited", title: "ویدئوی تدوین‌شده", hint: "فایل ویدئویی", accept: "video/*,.mkv" },
  { role: "video", variant: "original", title: "ویدئوی اصلی", hint: "فیلم خام و بدون تدوین", accept: "video/*,.mkv" },
  { role: "reel", variant: "edited", title: "ریلز", hint: "ویدئوی کوتاه؛ خودکار به قالب عمودی ۹:۱۶ درمی‌آید", accept: "video/*,.mkv" },
];
const ICON: Record<Role, string> = { audio: "audio", video: "video", reel: "reels" };
const STATE: Record<string, string> = { uploaded: "در صف پردازش", processing: "در حال پردازش", ready: "آماده", failed: "ناموفق", draft: "آماده", published: "آماده" };

export const filePath = (id: string | number, role: Role, variant: Variant) => `/media/files?id=${id}&role=${role}&variant=${variant}`;

type F = { id: number; role: Role; variant: Variant; status: string; duration_sec: number };
type Data = { main: { role: Role; variant: Variant; status: string }; files: F[] };

export default function MediaFiles({ id, onCount }: { id: string; onCount?: (n: number) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [pct, setPct] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState({ t: "", ok: true });
  const [over, setOver] = useState("");

  const load = useCallback(async () => { const r = await aGet<Data>(`/media/${id}/files`); if (r) setD(r); }, [id]);
  useEffect(() => { load(); }, [load]);
  // تعداد فایل‌های ثبت‌شده برای نمایش در سربرگ «فایل‌ها و کاور»
  useEffect(() => { if (d) onCount?.(d.files.length); }, [d, onCount]);
  const pending = !!d?.files.some((f) => f.status === "uploaded" || f.status === "processing");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [pending, load]);

  async function send(role: Role, variant: Variant, file: FileSrc | undefined) {
    if (!file) return;
    const key = `${role}-${variant}`;
    const fd = new FormData();
    setMsg({ t: "", ok: true });
    setPct((c) => ({ ...c, [key]: 0 }));
    const r = await uploadSrc(filePath(id, role, variant), fd, file, (n) => setPct((c) => ({ ...c, [key]: n })));
    setPct((c) => { const n = { ...c }; delete n[key]; return n; });
    setMsg(r.status === 200 ? { t: "فایل دریافت شد و پردازش آغاز شد.", ok: true } : { t: uploadError(r), ok: false });
    load();
  }

  if (!d) return null;
  return (
    <Section title="فایل‌های اثر">
      <p className="muted">برای یک اثر می‌توانید صوت، ویدئو و ریلز را کنار هم بگذارید، و از صوت و ویدئو هم نسخه «تدوین‌شده» و هم «اصلی». بازدیدکننده هر کدام را که موجود باشد از بالای صفحه اثر انتخاب می‌کند. فایل را می‌توانید روی کارت بکشید و رها کنید.</p>
      <Notice msg={msg.t} ok={msg.ok} />
      <div className="mf-grid">
        {SLOTS.map((s) => {
          const key = `${s.role}-${s.variant}`;
          const isMain = d.main.role === s.role && d.main.variant === s.variant;
          const f = d.files.find((x) => x.role === s.role && x.variant === s.variant);
          const busy = key in pct;
          const state = isMain ? d.main.status : f?.status;
          return (
            <div key={key} className={`mf ${isMain || f ? "has" : ""} ${over === key ? "over" : ""}`}
              onDragOver={(e) => { if (!isMain) { e.preventDefault(); setOver(key); } }} onDragLeave={() => setOver("")}
              onDrop={(e) => { if (isMain) return; e.preventDefault(); setOver(""); send(s.role, s.variant, e.dataTransfer.files[0]); }}>
              <div className="mf-h"><Icon name={ICON[s.role]} size={20} /><b>{s.title}</b></div>
              <small className="muted">{isMain ? "فایل اصلی اثر (برای تغییرش از «جایگزینی فایل» استفاده کنید)" : s.hint}</small>
              <span className={`mf-st ${state ?? "none"}`}>{state ? STATE[state] ?? state : "بارگذاری نشده"}{f?.duration_sec ? ` · ${fmtDur(f.duration_sec)}` : ""}</span>
              {busy && <><progress value={pct[key]} max={100} aria-label={`آپلود ${s.title}`} /><small>{pct[key].toLocaleString("fa-IR")}٪</small></>}
              <div className="mf-act">
                {isMain ? (
                  <button type="button" className="btn" onClick={async () => {
                    const v = s.variant === "edited" ? "original" : "edited";
                    const r = await aPut(`/media/${id}/variant`, { variant: v });
                    setMsg(r ? { t: "نسخه فایل اصلی تغییر کرد.", ok: true } : { t: "جایگاه مقصد خالی نیست؛ ابتدا فایل آن را حذف کنید.", ok: false });
                    load();
                  }}>{s.variant === "edited" ? "این فایل «اصلی» است" : "این فایل «تدوین‌شده» است"}</button>
                ) : (
                  <>
                    <label className={`btn ${f ? "" : "pri"}`} aria-disabled={busy}>
                      <Icon name="plus" size={16} />{f ? "جایگزینی" : "افزودن فایل"}
                      <input type="file" accept={s.accept} hidden disabled={busy} onChange={(e) => { send(s.role, s.variant, e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                    <LibraryButton accept={s.role === "audio" ? ["audio", "video"] : ["video"]} label="از رسانه" disabled={busy}
                      onPick={(x) => x[0] && send(s.role, s.variant, { lib: x[0].id, name: x[0].name + x[0].ext, kind: x[0].kind })} />
                    {f && <button type="button" className="btn danger" onClick={async () => { if (confirm(`«${s.title}» حذف شود؟`)) { await aDel(`/media/${id}/files/${f.id}`); load(); } }}>حذف</button>}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
