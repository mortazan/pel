"use client";

import { useCallback, useEffect, useState } from "react";
import { aDel, aGet, aPut, when } from "@/lib/admin";
import { Badge, Notice, Section } from "@/components/admin/ui";
import DataTable from "@/components/admin/DataTable";
import Icon from "@/components/Icon";

const FLAG: Record<string, string> = { link: "حاوی لینک یا شماره", new_user: "کاربر جدید", reports: "گزارش کاربران" };
const ST: [string, string][] = [["pending", "در انتظار بررسی"], ["approved", "تأییدشده"], ["rejected", "ردشده"], ["all", "همه"]];
const fa = (n: number) => Number(n || 0).toLocaleString("fa-IR");

export default function Moderation() {
  const [status, setStatus] = useState("pending");
  const [reports, setReports] = useState<any[]>([]);
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const loadReports = useCallback(() => { aGet<any[]>("/reports").then((d) => setReports(d ?? [])); }, []);
  useEffect(() => { loadReports(); }, [loadReports]);
  const load = () => { setReload((n) => n + 1); loadReports(); };

  const set = async (id: number, body: object) => { await aPut(`/comments/${id}`, body); load(); };
  const ban = async (c: any, days: number) => {
    if (days > 0 && !confirm(`کاربر ${c.email} برای ${days} روز از نظر دادن محروم شود؟`)) return;
    const r = await aPut(`/users/${c.user_id}/comment-ban`, { days });
    setMsg(r ? (days > 0 ? "کاربر محدود شد." : "محدودیت برداشته شد.") : "ناموفق بود.");
    load();
  };

  return (
    <>
      <Notice msg={msg} />
      <Section title={`نظرات${total !== null ? ` (${fa(total)})` : ""}`}>
        {status === "pending" && <p className="muted">نظر کاربر جدید و نظر دارای لینک یا شماره، و نظری که ۳ گزارش مستقل گرفته، اینجا می‌آید. کاربری که ۳ نظر تأییدشده و هیچ ردی در ۳۰ روز اخیر نداشته باشد، بعد از آن مستقیم منتشر می‌شود.</p>}
        <DataTable t="comments" img="cover_url" params={{ status }} reload={reload} onTotal={setTotal} hide={["id"]} searchHint="جست‌وجو در متن، کاربر یا اثر…" empty="موردی نیست."
          toolbar={<div className="seg sm" role="tablist" aria-label="وضعیت نظر">{ST.map(([k, l]) => <button key={k} role="tab" aria-selected={status === k} className={status === k ? "on" : ""} onClick={() => setStatus(k)}>{l}</button>)}</div>}
          render={{
            body: (c) => (
              <div className="dt-cm">
                <p>{c.pinned && <i className="dt-pin" title="سنجاق‌شده"><Icon name="bookmark" size={12} /></i>}{c.body}</p>
                <small className="muted">
                  {c.parent_id ? "پاسخ · " : ""}{c.edited_at ? "ویرایش‌شده · " : ""}{c.flag ? `دلیل صف: ${FLAG[c.flag] ?? c.flag}` : ""}{c.banned ? " · محدود به نظر" : ""}
                </small>
              </div>
            ),
            email: (c) => <span className="dt-title">{c.display_name || "—"}<small dir="ltr">{c.email}</small></span>,
            media_title: (c) => <a className="dt-title" href={`/m/${c.media_slug}`} target="_blank" rel="noreferrer">{c.media_title}</a>,
            reports: (c) => Number(c.reports) > 0 ? <span className="badge b-failed">{fa(c.reports)}</span> : <span className="muted">۰</span>,
          }}
          actions={(c) => <>
            {c.status !== "approved" && <button className="btn sm pri ib-sq" title="تأیید" aria-label="تأیید" onClick={() => set(c.id, { status: "approved" })}><Icon name="check" size={14} /></button>}
            {c.status !== "rejected" && <button className="btn sm danger ib-sq" title="رد" aria-label="رد" onClick={() => set(c.id, { status: "rejected" })}><Icon name="close" size={14} /></button>}
            {c.status === "approved" && <button className="btn sm ib-sq" title={c.pinned ? "برداشتن سنجاق" : "سنجاق"} aria-label="سنجاق" onClick={() => set(c.id, { pinned: !c.pinned })}><Icon name="bookmark" size={14} /></button>}
            {c.banned ? <button className="btn sm" onClick={() => ban(c, 0)}>رفع محدودیت</button> : <button className="btn sm" title="محدودیت ۷ روزه برای نظر دادن" onClick={() => ban(c, 7)}>محدودیت</button>}
          </>} />
      </Section>
      <Section title={`گزارش‌های کاربران (${fa(reports.length)})`}>
        {reports.length === 0 && <p className="muted">گزارشی نیست.</p>}
        {reports.map((r) => (
          <article key={r.id} className="item">
            <p><Badge status="draft">{r.target_type === "comment" ? "نظر" : r.target_type === "media" ? "اثر" : r.target_type}</Badge> #{r.target_id} — {r.reason || "بدون توضیح"}</p>
            <small className="muted">{r.email || "ناشناخته"} · {when(r.created_at)}</small>
            <div className="row-btns"><button className="btn sm" onClick={async () => { await aDel(`/reports/${r.id}`); loadReports(); }}>بسته شد</button></div>
          </article>
        ))}
      </Section>
    </>
  );
}
