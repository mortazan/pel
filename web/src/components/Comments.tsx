"use client";

import Link from "@/components/Link";
import { useRouter, usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { clientFetch, isAuthed, refreshSession } from "@/lib/client";

type C = {
  id: number; body: string; pinned: boolean; created_at: string; edited_at?: string | null; user_name: string; is_staff: boolean;
  likes: number; liked: boolean; mine: boolean; replies?: C[];
};
type Resp = { items: C[]; total: number; top_total: number; page: number; pages: number; locked: boolean };

const fa = (s: string | number) => String(s).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const EDIT_MS = 15 * 60 * 1000;

function ago(iso: string) {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("fa", { numeric: "auto" });
  const a = Math.abs(diff);
  if (a < 60) return "همین الان";
  if (a < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (a < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString("fa-IR");
}

export default function Comments({ slug, mediaId }: { slug: string; mediaId: number }) {
  const router = useRouter();
  const path = usePathname();
  const [data, setData] = useState<Resp | null>(null);
  const [items, setItems] = useState<C[]>([]);
  const [sort, setSort] = useState<"new" | "top">("new");
  const [loading, setLoading] = useState(true);
  const [authed, setAuthed] = useState(false);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<{ id: number; name: string } | null>(null);
  const [edit, setEdit] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);

  const focusRef = useRef("");
  const scrollTo = useRef("");
  const load = useCallback(async (page: number, s: "new" | "top", append: boolean, focus = "") => {
    setLoading(true);
    const d = await clientFetch<Resp>(`/media/${slug}/comments?page=${page}&sort=${s}${focus ? `&focus=${encodeURIComponent(focus)}` : ""}`);
    setLoading(false);
    if (!d) return;
    if (focus) scrollTo.current = focus;
    setData(d);
    setItems((prev) => (append ? [...prev, ...d.items] : d.items));
  }, [slug]);

  useEffect(() => { refreshSession().then(setAuthed); }, []);
  // لینک اعلان پاسخ: ‎/m/slug?c=شناسه‌نظر
  useEffect(() => { focusRef.current = new URLSearchParams(window.location.search).get("c") ?? ""; }, []);
  useEffect(() => { const f = focusRef.current; focusRef.current = ""; load(1, sort, false, f); }, [load, sort]);
  useEffect(() => {
    if (!scrollTo.current) return;
    const el = document.getElementById(`c-${scrollTo.current}`);
    if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("cm-focus"); scrollTo.current = ""; }
  }, [items]);

  const say = (t: string, ok = true) => setMsg({ t, ok });
  const needLogin = () => { if (!isAuthed()) { router.push(`/login?next=${encodeURIComponent(path)}`); return true; } return false; };

  async function submit() {
    if (needLogin()) return;
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/comments/${mediaId}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "plan3" }, body: JSON.stringify({ body: text, parent_id: reply?.id ?? null }) }).catch(() => null);
    setBusy(false);
    if (!res) { say("ارتباط با سرور برقرار نشد.", false); return; }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { say(j.error ?? "ثبت نظر ناموفق بود.", false); return; }
    setText(""); setReply(null);
    if (j.status === "approved") { say("نظر شما ثبت شد."); load(1, sort, false); }
    else say("نظر شما دریافت شد و پس از بررسی مدیران نمایش داده می‌شود.");
  }

  async function like(c: C) {
    if (needLogin()) return;
    const r = await clientFetch<{ liked: boolean }>(`/like/comment/${c.id}`, { method: "POST" });
    if (!r) return;
    const upd = (x: C): C => (x.id === c.id ? { ...x, liked: r.liked, likes: x.likes + (r.liked ? 1 : -1) } : { ...x, replies: x.replies?.map(upd) });
    setItems((l) => l.map(upd));
  }

  async function report(c: C) {
    if (needLogin()) return;
    const reason = window.prompt("دلیل گزارش (اختیاری):", "");
    if (reason === null) return;
    const r = await clientFetch(`/report`, { method: "POST", body: JSON.stringify({ target_type: "comment", target_id: c.id, reason }) });
    say(r ? "گزارش شما ثبت شد؛ سپاس." : "ثبت گزارش ناموفق بود.", !!r);
  }

  async function saveEdit() {
    if (!edit) return;
    setBusy(true);
    const res = await fetch(`/api/me/comments/${edit.id}`, { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "plan3" }, body: JSON.stringify({ body: edit.text }) }).catch(() => null);
    setBusy(false);
    const j = await res?.json().catch(() => ({}));
    if (!res?.ok) { say(j?.error ?? "ویرایش ناموفق بود.", false); return; }
    setEdit(null);
    say(j.status === "pending" ? "نظر ویرایش‌شده برای بررسی مجدد ارسال شد." : "نظر ویرایش شد.");
    load(1, sort, false);
  }

  async function remove(c: C) {
    if (!confirm("نظر شما حذف شود؟")) return;
    const r = await clientFetch(`/me/comments/${c.id}`, { method: "DELETE" });
    if (r) { say("نظر حذف شد."); load(1, sort, false); }
  }

  const one = (c: C, root: C | null) => {
    const canEdit = c.mine && Date.now() - new Date(c.created_at).getTime() < EDIT_MS;
    return (
      <article key={c.id} id={`c-${c.id}`} className={`cm ${root ? "cm-r" : ""} ${c.pinned ? "cm-pin" : ""}`}>
        <header>
          <b>{fa(c.user_name)}</b>
          {c.is_staff && <span className="cm-badge">مدیر</span>}
          {c.pinned && <span className="cm-badge pin">سنجاق‌شده</span>}
          <small className="muted">{ago(c.created_at)}{c.edited_at ? " · ویرایش‌شده" : ""}</small>
        </header>
        {edit?.id === c.id ? (
          <div className="cm-edit">
            <textarea value={edit.text} maxLength={2000} rows={3} onChange={(e) => setEdit({ id: c.id, text: e.target.value })} aria-label="ویرایش نظر" />
            <div className="row-btns"><button className="btn pri" disabled={busy || edit.text.trim().length < 2} onClick={saveEdit}>ذخیره</button><button className="btn" onClick={() => setEdit(null)}>انصراف</button></div>
          </div>
        ) : <p className="cm-body">{c.body}</p>}
        <footer>
          <button className={`linkbtn ${c.liked ? "on" : ""}`} aria-pressed={c.liked} onClick={() => like(c)}>♥ {c.likes ? fa(c.likes) : ""} پسندیدم</button>
          <button className="linkbtn" onClick={() => { if (!needLogin()) { setReply({ id: (root ?? c).id, name: c.user_name }); document.getElementById("cm-box")?.focus(); } }}>پاسخ</button>
          {canEdit && <button className="linkbtn" onClick={() => setEdit({ id: c.id, text: c.body })}>ویرایش</button>}
          {c.mine ? <button className="linkbtn" onClick={() => remove(c)}>حذف</button> : <button className="linkbtn" onClick={() => report(c)}>گزارش</button>}
        </footer>
        {!root && c.replies && c.replies.length > 0 && <div className="cm-replies">{c.replies.map((r) => one(r, c))}</div>}
      </article>
    );
  };

  return (
    <section className="comments" id="comments" aria-label="نظرات">
      <div className="sec">
        <h2>نظرات{data ? ` (${fa(data.total)})` : ""}</h2>
        <select value={sort} onChange={(e) => setSort(e.target.value as "new" | "top")} aria-label="مرتب‌سازی نظرات">
          <option value="new">جدیدترین</option><option value="top">محبوب‌ترین</option>
        </select>
      </div>

      {data?.locked ? (
        <p className="muted">نظرات این اثر بسته شده است.</p>
      ) : authed ? (
        <div className="cm-form">
          {reply && <div className="cm-replying">پاسخ به {fa(reply.name)} <button className="linkbtn" onClick={() => setReply(null)}>لغو</button></div>}
          <textarea id="cm-box" value={text} maxLength={2000} rows={3} placeholder="نظر خود را بنویسید… (لطفاً مؤدبانه؛ لینک و شماره تماس مجاز نیست)" onChange={(e) => setText(e.target.value)} aria-label="نظر شما" />
          <div className="row-btns" style={{ justifyContent: "space-between" }}>
            <small className="muted">{fa(text.length)} / {fa(2000)}</small>
            <button className="btn pri" disabled={busy || text.trim().length < 2} onClick={submit}>{busy ? "در حال ارسال…" : reply ? "ارسال پاسخ" : "ارسال نظر"}</button>
          </div>
          <small className="muted">نام نمایشی شما را می‌توانید در بخش «حساب من ← کتابخانه» تغییر دهید.</small>
        </div>
      ) : (
        <p className="muted"><Link href={`/login?next=${encodeURIComponent(path)}`}>وارد شوید</Link> تا نظر بدهید.</p>
      )}
      {msg && <p role="status" className={msg.ok ? "muted" : ""} style={msg.ok ? undefined : { color: "#ff8a8d" }}>{msg.t}</p>}

      {items.length === 0 && !loading && <p className="muted">هنوز نظری ثبت نشده است. اولین نفر باشید.</p>}
      <div className="cm-list">{items.map((c) => one(c, null))}</div>
      {loading && <p className="muted">در حال بارگذاری…</p>}
      {data && data.page < data.pages && !loading && <p><button className="btn" onClick={() => load(data.page + 1, sort, true)}>نظرهای بیشتر</button></p>}
    </section>
  );
}
