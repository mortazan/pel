"use client";

import { useCallback, useEffect, useState } from "react";
import { aGet, aPut, when } from "@/lib/admin";
import { Section } from "@/components/admin/ui";

const ST: Record<string, string> = { submitted: "ثبت‌شده", reviewing: "در حال بررسی", quoted: "قیمت‌گذاری‌شده", paid: "پرداخت‌شده", in_progress: "در حال انجام", delivered: "تحویل‌شده", canceled: "لغوشده" };

export default function Orders() {
  const [rows, setRows] = useState<any[]>([]);
  const [price, setPrice] = useState<Record<number, string>>({});
  const load = useCallback(() => aGet<any[]>("/orders").then((d) => setRows(d ?? [])), []);
  useEffect(() => { load(); }, [load]);
  return (
    <Section title="سفارش‌ها">
      {rows.length === 0 && <p className="muted">سفارشی ثبت نشده است.</p>}
      {rows.map((o) => (
        <article key={o.id} className="item">
          <p><b>#{o.id}</b> · {o.type} · {o.email} · {when(o.created_at)}</p>
          <pre className="pre">{JSON.stringify(o.details, null, 2)}</pre>
          <div className="inline">
            <select defaultValue={o.status} onChange={async (e) => { await aPut(`/orders/${o.id}`, { status: e.target.value }); load(); }}>
              {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input dir="ltr" inputMode="numeric" placeholder={o.price ? `قیمت فعلی: ${Number(o.price).toLocaleString("fa-IR")} تومان` : "قیمت (تومان)"}
              value={price[o.id] ?? ""} onChange={(e) => setPrice({ ...price, [o.id]: e.target.value.replace(/\D/g, "") })} />
            <button className="btn pri" disabled={!price[o.id]} onClick={async () => { await aPut(`/orders/${o.id}`, { status: "quoted", price: Number(price[o.id]) }); setPrice({ ...price, [o.id]: "" }); load(); }}>ثبت قیمت</button>
          </div>
        </article>
      ))}
    </Section>
  );
}
