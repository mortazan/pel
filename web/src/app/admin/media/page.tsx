"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { aDel, aPost, STATUS_FA } from "@/lib/admin";
import { clientFetch } from "@/lib/client";
import { Notice, Section } from "@/components/admin/ui";
import DataTable from "@/components/admin/DataTable";
import Icon from "@/components/Icon";

// مدت به‌صورت «ساعت:دقیقه:ثانیه» با رقم فارسی
const dur = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
  const p = (n: number) => String(n).padStart(2, "0");
  return (h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
};

function List() {
  const sp = useSearchParams();
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [kind, setKind] = useState("");
  const [year, setYear] = useState("");
  const [msg, setMsg] = useState("");
  const [reload, setReload] = useState(0);
  const [years, setYears] = useState<{ year: number; n: number }[]>([]);
  useEffect(() => { clientFetch<{ year: number; n: number }[]>("/media-years").then((d) => setYears(d ?? [])); }, []);

  async function act(id: number, what: "publish" | "unpublish" | "delete", title: string) {
    if (what === "delete" && !confirm(`«${title}» و فایل‌هایش برای همیشه حذف شود؟`)) return;
    const r = what === "delete" ? await aDel(`/media/${id}`) : await aPost(`/media/${id}/${what}`);
    setMsg(r ? "انجام شد." : "عملیات ناموفق بود.");
    setReload((n) => n + 1);
  }

  return (
    <Section title="آثار" actions={<span className="row-btns">
      <button className="btn" onClick={async () => { const r = await aPost<{ found: number; queued: number }>("/thumbs/backfill"); setMsg(r ? `${r.found.toLocaleString("fa-IR")} ویدئوی بدون پیش‌نمایش پیدا شد؛ ${r.queued.toLocaleString("fa-IR")} مورد در صف ساخت رفت.` : "ناموفق بود."); }}>ساخت پیش‌نمایش برای ویدئوهای قدیمی</button>
      <Link href="/admin/media/new" className="btn pri">آپلود اثر جدید</Link></span>}>
      <Notice msg={msg} />
      <DataTable t="media" img="cover_url" params={{ status, kind, year }} reload={reload} searchHint="جست‌وجوی عنوان یا مداح…" empty="اثری پیدا نشد."
        hide={["id", "year_sh", "year_hq", "duration_sec", "comments"]}
        toolbar={<>
          <select className="dt-sel" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="وضعیت">
            <option value="">همه وضعیت‌ها</option>
            {Object.entries(STATUS_FA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="dt-sel" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع">
            <option value="">صوت و ویدئو</option><option value="audio">صوت</option><option value="video">ویدئو</option>
          </select>
          <select className="dt-sel" value={year} onChange={(e) => setYear(e.target.value)} aria-label="سال شمسی">
            <option value="">همه سال‌ها</option>
            {years.map((y) => <option key={y.year} value={y.year}>{y.year.toLocaleString("fa-IR", { useGrouping: false })}</option>)}
          </select>
        </>}
        render={{
          title: (m) => <Link className="dt-title" href={`/admin/media/${m.id}`} title={m.duration_sec ? `مدت: ${dur(Number(m.duration_sec))}` : "مدت نامشخص"}>{m.title}<small dir="ltr">{m.slug}</small></Link>,
          kind: (m) => <span className={`dt-kind ic ${m.kind}`} title={m.kind === "audio" ? "صوت" : "ویدئو"} aria-label={m.kind === "audio" ? "صوت" : "ویدئو"}><Icon name={m.kind === "audio" ? "audio" : "video"} size={15} /></span>,
        }}
        actions={(m) => <>
          <Link className="btn sm ib-sq" href={`/admin/media/${m.id}`} title="ویرایش" aria-label="ویرایش"><Icon name="edit" size={14} /></Link>
          {m.status === "draft" && <button className="btn sm pri" onClick={() => act(m.id, "publish", m.title)}>انتشار</button>}
          {m.status === "published" && <>
            <Link className="btn sm ib-sq" href={`/m/${m.slug}`} target="_blank" title="مشاهده در سایت" aria-label="مشاهده در سایت"><Icon name="eye" size={14} /></Link>
            <button className="btn sm ib-sq" title="لغو انتشار" aria-label="لغو انتشار" onClick={() => act(m.id, "unpublish", m.title)}><Icon name="close" size={14} /></button>
          </>}
          <button className="btn sm danger ib-sq" title="حذف" aria-label="حذف" onClick={() => act(m.id, "delete", m.title)}><Icon name="trash" size={14} /></button>
        </>} />
    </Section>
  );
}

export default function MediaAdmin() {
  return <Suspense fallback={null}><List /></Suspense>;
}
