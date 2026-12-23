"use client";

import { useState } from "react";
import ListCard, { PlList } from "./ListCard";
import { foldFa } from "@/lib/fold";

export default function ListsIndex({ lists }: { lists: PlList[] }) {
  const [q, setQ] = useState("");
  const k = foldFa(q);
  const shown = k ? lists.filter((l) => foldFa(`${l.title} ${l.description ?? ""} ${l.search ?? ""}`).includes(k)) : lists;
  return (
    <>
      <div className="pl-head">
        <h1>لیست‌های پخش</h1>
        <input type="search" className="pl-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در لیست‌ها و آثار آن‌ها…" aria-label="جست‌وجوی لیست پخش" />
      </div>
      {shown.length ? <div className="pl-grid">{shown.map((l) => <ListCard key={l.id} l={l} />)}</div>
        : <p className="muted">{lists.length ? "لیستی با این عبارت پیدا نشد." : "هنوز لیست پخشی ساخته نشده است."}</p>}
    </>
  );
}
