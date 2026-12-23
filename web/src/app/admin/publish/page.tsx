"use client";

import { useCallback, useEffect, useState } from "react";
import { aGet, aPost, when } from "@/lib/admin";
import { Section } from "@/components/admin/ui";

const ST: Record<string, string> = { pending: "در انتظار", sending: "در حال ارسال", done: "انجام شد", retry: "تلاش مجدد", failed: "ناموفق", manual: "نیازمند انتشار دستی" };

export default function PublishQueue() {
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(() => aGet<any[]>("/publish-jobs").then((d) => setRows(d ?? [])), []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  return (
    <Section title="صف انتشار در شبکه‌ها">
      <p className="muted">برای افزودن، از صفحه ویرایش یک اثر منتشرشده استفاده کنید.</p>
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>اثر</th><th>پلتفرم</th><th>وضعیت</th><th>زمان</th><th>نتیجه</th><th /></tr></thead>
        <tbody>{rows.map((j) => (
          <tr key={j.id}>
            <td>#{j.media_id}</td><td>{j.platform}</td><td>{ST[j.status] ?? j.status}</td><td>{when(j.scheduled_at)}</td>
            <td>{j.result_url ? <a href={j.result_url} target="_blank" rel="noreferrer">لینک</a> : <small className="muted">{j.error}</small>}</td>
            <td>{["failed", "manual"].includes(j.status) && <button className="btn" onClick={async () => { await aPost(`/publish-jobs/${j.id}/retry`); load(); }}>تلاش مجدد</button>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {rows.length === 0 && <p className="muted">موردی در صف نیست.</p>}
    </Section>
  );
}
