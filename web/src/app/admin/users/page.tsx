"use client";

import { useState } from "react";
import { aPut } from "@/lib/admin";
import { Notice, Section } from "@/components/admin/ui";
import DataTable from "@/components/admin/DataTable";

// پیش‌نمایش حرف اول نام یا ایمیل، چون کاربران عکس پروفایل ندارند
const initial = (u: any) => (String(u.display_name || u.email || u.phone || "؟").trim()[0] ?? "؟").toUpperCase();
const hue = (id: number) => (Number(id) * 47) % 360;

export default function Users() {
  const [msg, setMsg] = useState({ t: "", ok: true });
  const [role, setRole] = useState("");
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  return (
    <Section title={`کاربران${total !== null ? ` (${total.toLocaleString("fa-IR")})` : ""}`}>
      <Notice msg={msg.t} ok={msg.ok} />
      <DataTable t="users" params={{ role }} reload={reload} onTotal={setTotal} searchHint="جست‌وجوی نام، ایمیل یا شماره…" empty="کاربری پیدا نشد."
        toolbar={<select value={role} onChange={(e) => setRole(e.target.value)} aria-label="نقش"><option value="">همه نقش‌ها</option><option value="admin">مدیران</option><option value="user">کاربران</option></select>}
        thumb={(u) => <span className="dt-th r dt-ini" style={{ ["--h" as any]: hue(u.id) }}>{initial(u)}</span>}
        render={{
          display_name: (u) => <span className="dt-title">{u.display_name || <span className="muted">بدون نام</span>}{u.banned && <small className="dt-warn">محدود به نظر</small>}</span>,
          email: (u) => <span dir="ltr">{u.email || "—"}</span>,
          phone: (u) => <span dir="ltr">{u.phone || "—"}</span>,
          role: (u) => (
            <select value={u.role} aria-label="نقش" className={`dt-role ${u.role === "admin" ? "adm" : ""}`} onChange={async (e) => {
              const r = await aPut(`/users/${u.id}/role`, { role: e.target.value });
              setMsg(r ? { t: "نقش تغییر کرد (کاربر با ورود دوباره اعمال می‌شود).", ok: true } : { t: "تغییر نقش ممکن نیست.", ok: false });
              setReload((n) => n + 1);
            }}><option value="user">کاربر</option><option value="admin">مدیر</option></select>
          ),
        }} />
    </Section>
  );
}
