"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clientFetch } from "@/lib/client";
import { aDel, aGet, aPost, aPut, when } from "@/lib/admin";
import { parseT } from "@/lib/time";
import { Badge, Field, Notice, Section } from "@/components/admin/ui";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import Icon from "@/components/Icon";

type M = { id: number; slug: string; title: string; kind: "audio" | "video"; artist: string; duration_sec: number; cover_url?: string };
const fa = (n: number) => Number(n).toLocaleString("fa-IR");
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function Creator({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<M[]>([]);
  const [m, setM] = useState<M | null>(null);
  const [start, setStart] = useState("0:00");
  const [end, setEnd] = useState("0:30");
  const [caption, setCaption] = useState("");
  const [lyrics, setLyrics] = useState(true);
  const [wave, setWave] = useState(true);
  const [pub, setPub] = useState(false);
  const [notify, setNotify] = useState(true);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [job, setJob] = useState<{ id: number; status: string } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => aGet<M[]>(`/media?status=published&q=${encodeURIComponent(q.trim())}`).then((d) => setFound(d ?? [])), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const s = parseT(start), e = parseT(end), len = e - s;
  const valid = !!m && len >= 3 && len <= 90 && s >= 0 && (!m.duration_sec || e <= m.duration_sec + 1);

  async function submit() {
    if (!m) return;
    setMsg(""); setBad(false);
    const r = await aPost<{ clip_id: number }>("/reels", { slug: m.slug, start_sec: s, end_sec: e, caption, lyrics, waveform: m.kind === "audio" && wave, publish: pub, notify: pub && notify });
    if (!r?.clip_id) { setBad(true); setMsg("ثبت نشد؛ بازه (۳ تا ۹۰ ثانیه) و اثر را بررسی کنید."); return; }
    setJob({ id: r.clip_id, status: "queued" });
    timer.current = setInterval(async () => {
      const j = await clientFetch<{ status: string }>(`/me/clips/${r.clip_id}`);
      if (!j) return;
      setJob({ id: r.clip_id, status: j.status });
      if (j.status === "done" || j.status === "failed") {
        if (timer.current) clearInterval(timer.current);
        setMsg(j.status === "done" ? (pub ? "ریلز ساخته و منتشر شد." : "ریلز ساخته شد (پیش‌نویس).") : "ساخت ریلز ناموفق بود؛ لاگ worker را ببینید.");
        setBad(j.status === "failed");
        onDone();
      }
    }, 3000);
  }

  return (
    <>
      <Notice msg={msg} ok={!bad} />
      <ol className="rl-steps"><li className={m ? "ok" : "on"}>انتخاب اثر</li><li className={m ? "on" : ""}>بازه و کپشن</li><li className={job ? (job.status === "done" ? "ok" : "on") : ""}>ساخت و انتشار</li></ol>
      <Field label="جست‌وجوی اثر منتشرشده"><input value={q} onChange={(x) => { setQ(x.target.value); setM(null); }} placeholder="عنوان اثر…" /></Field>
      {!m && found.length > 0 && (
        <div className="arow">
          {found.map((x) => <button key={x.id} className="ar rl-pick" style={{ textAlign: "start" }} onClick={() => { setM(x); setQ(x.title); setFound([]); setEnd(mmss(Math.min(30, x.duration_sec || 30))); }}>
            <span className="rl-pcv" style={x.cover_url ? { backgroundImage: `url(${x.cover_url})` } : undefined} />
            <div><b>{x.title}</b><br /><small className="muted">{x.kind === "audio" ? "صوت" : "ویدئو"} · {x.artist || "—"} · {x.duration_sec ? mmss(x.duration_sec) : ""}</small></div>
          </button>)}
        </div>
      )}
      {m && (
        <>
          <div className="rl-sel">
            <span className="rl-pcv" style={m.cover_url ? { backgroundImage: `url(${m.cover_url})` } : undefined} />
            <div><b>{m.title}</b><small className="muted">{m.kind === "audio" ? "صوت" : "ویدئو"} · {m.artist || "—"}{m.duration_sec ? ` · ${mmss(m.duration_sec)}` : ""}</small></div>
            <button type="button" className="btn sm" onClick={() => { setM(null); setQ(""); }}>تغییر اثر</button>
          </div>
          {m.duration_sec > 0 && (
            <div className="rl-range" aria-hidden>
              <i style={{ insetInlineStart: `${Math.max(0, Math.min(100, (s / m.duration_sec) * 100))}%`, width: `${Math.max(0, Math.min(100, (Math.max(0, len) / m.duration_sec) * 100))}%` }} />
            </div>
          )}
          <div className="row-btns rl-pre">
            <span className="muted">مدت سریع:</span>
            {[15, 30, 45, 60].map((n) => <button key={n} type="button" className={`chip ${Math.round(len) === n ? "on" : ""}`} onClick={() => setEnd(mmss(Math.min(s + n, m.duration_sec || s + n)))}>{fa(n)} ثانیه</button>)}
          </div>
          <div className="grid2">
            <Field label="شروع (ثانیه یا mm:ss)"><input value={start} onChange={(x) => setStart(x.target.value)} dir="ltr" /></Field>
            <Field label="پایان (ثانیه یا mm:ss)" hint={`مدت ریلز: ${len > 0 ? fa(Math.round(len)) : "—"} ثانیه (۳ تا ۹۰)${m.duration_sec ? ` · مدت اثر ${mmss(m.duration_sec)}` : ""}`}><input value={end} onChange={(x) => setEnd(x.target.value)} dir="ltr" /></Field>
            <div className="full"><Field label="کپشن (حداکثر ۳۰۰ نویسه)"><textarea rows={2} maxLength={300} value={caption} onChange={(x) => setCaption(x.target.value)} /></Field></div>
          </div>
          <div className="row-btns">
            <label className="chk"><input type="checkbox" checked={lyrics} onChange={(x) => setLyrics(x.target.checked)} /> متن همگام روی ویدئو</label>
            {m.kind === "audio" && <label className="chk"><input type="checkbox" checked={wave} onChange={(x) => setWave(x.target.checked)} /> موج صوتی (برای اثر صوتی)</label>}
            <label className="chk"><input type="checkbox" checked={pub} onChange={(x) => setPub(x.target.checked)} /> انتشار خودکار پس از ساخت</label>
            {pub && <label className="chk"><input type="checkbox" checked={notify} onChange={(x) => setNotify(x.target.checked)} /> اعلان به دنبال‌کنندگان مداح</label>}
          </div>
          <div className="row-btns">
            <button className="btn pri" disabled={!valid || (!!job && job.status !== "done" && job.status !== "failed")} onClick={submit}>ساخت ریلز</button>
            <button className="btn" onClick={onCancel}>بستن</button>
            {job && <span className={`rl-job ${job.status}`}>{job.status === "queued" ? "در صف" : job.status === "processing" ? "در حال پردازش…" : job.status === "done" ? "تمام شد" : "ناموفق"}</span>}
          </div>
        </>
      )}
    </>
  );
}

export default function AdminReels() {
  const [msg, setMsg] = useState({ t: "", ok: true });
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<{ id: number; title: string; text: string } | null>(null);
  const [notify, setNotify] = useState(true);
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const load = useCallback(() => setReload((n) => n + 1), []);
  const close = useCallback(() => { setOpen(false); setEdit(null); }, []);

  const act = async (p: Promise<unknown>, ok: string) => { const r = await p; setMsg(r ? { t: ok, ok: true } : { t: "ناموفق بود.", ok: false }); load(); };

  return (
    <>
      <Notice msg={msg.t} ok={msg.ok} />
      <FormDrawer open={open} onOpen={() => { setEdit(null); setOpen(true); }} onClose={close} editing={!!edit}
        title={edit ? `ویرایش کپشن «${edit.title}»` : "ساخت ریلز جدید"} addLabel="ساخت ریلز"
        hint={edit ? undefined : "یک بُرش ۳ تا ۹۰ ثانیه‌ای از اثر منتشرشده انتخاب کنید؛ ویدئوی عمودی با متن همگام و موج صوتی خودکار ساخته می‌شود."}>
        {edit ? (
          <>
            <textarea rows={3} maxLength={300} value={edit.text} onChange={(x) => setEdit({ ...edit, text: x.target.value })} aria-label="کپشن" />
            <small className="muted">{fa(edit.text.length)} / ۳۰۰ نویسه</small>
            <div className="row-btns">
              <button className="btn pri" onClick={async () => { await act(aPut(`/reels/${edit.id}`, { caption: edit.text }), "کپشن ذخیره شد."); close(); }}>ذخیره</button>
              <button className="btn" onClick={close}>انصراف</button>
            </div>
          </>
        ) : <Creator onDone={load} onCancel={close} />}
      </FormDrawer>
      <Section title={`ریلزها${total !== null ? ` (${fa(total)})` : ""}`} actions={<label className="chk"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> اعلان هنگام انتشار</label>}>
        <DataTable t="reels" params={{ status }} reload={reload} onTotal={setTotal} hide={["id"]} thumbClass="dt-reel" searchHint="جست‌وجو در اثر، مداح یا کپشن…" empty="هنوز ریلزی ساخته نشده است."
          toolbar={<select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="وضعیت"><option value="">همه وضعیت‌ها</option><option value="published">منتشرشده</option><option value="draft">پیش‌نویس</option></select>}
          thumb={(r) => (
            <a className="rl-th" href={r.status === "published" ? `/reels/${r.slug}` : r.video_url} target="_blank" rel="noreferrer" style={r.cover_url ? { backgroundImage: `url(${r.cover_url})` } : undefined} aria-label="پیش‌نمایش">
              <span><Icon name="play" size={12} /></span>
            </a>
          )}
          render={{
            media_title: (r) => <span className="dt-title">{r.media_title}<small>{when(r.created_at)}{r.video_url_sd ? " · نسخه سبک دارد" : ""}</small></span>,
            caption: (r) => <span className="muted dt-clip">{r.caption || "بدون کپشن"}</span>,
            status: (r) => <Badge status={r.status === "published" ? "published" : "draft"}>{r.status === "published" ? "منتشرشده" : "پیش‌نویس"}</Badge>,
            duration_sec: (r) => <span>{mmss(Number(r.duration_sec))}</span>,
          }}
          actions={(r) => <>
            {r.status === "published"
              ? <button className="btn sm" onClick={() => act(aPut(`/reels/${r.id}/unpublish`, {}), "از انتشار خارج شد.")}>لغو انتشار</button>
              : <button className="btn sm pri" onClick={() => act(aPut(`/reels/${r.id}/publish${notify ? "" : "?notify=0"}`, {}), notify ? "منتشر شد؛ اعلان برای دنبال‌کنندگان ارسال می‌شود." : "منتشر شد (بدون اعلان).")}>انتشار</button>}
            <button className="btn sm ib-sq" title="ویرایش کپشن" aria-label="ویرایش کپشن" onClick={() => { setEdit({ id: Number(r.id), title: r.media_title, text: r.caption }); setOpen(true); }}><Icon name="edit" size={14} /></button>
            <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={() => { if (confirm("این ریلز و فایل‌هایش حذف شود؟")) act(aDel(`/reels/${r.id}`), "حذف شد."); }}><Icon name="trash" size={14} /></button>
          </>} />
      </Section>
    </>
  );
}
