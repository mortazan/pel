"use client";

import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";

// نام نمایشی که زیر نظرها دیده می‌شود (به‌جای شماره یا ایمیل)
export default function ProfileForm() {
  const [name, setName] = useState("");
  const [def, setDef] = useState("");
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  useEffect(() => { clientFetch<{ display_name: string; default_name: string }>("/me/profile").then((d) => { if (d) { setName(d.display_name); setDef(d.default_name); } }); }, []);

  async function save() {
    const res = await fetch("/api/me/profile", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "plan3" }, body: JSON.stringify({ display_name: name }) }).catch(() => null);
    const j = await res?.json().catch(() => ({}));
    setMsg(res?.ok ? { t: "ذخیره شد.", ok: true } : { t: j?.error ?? "ذخیره ناموفق بود.", ok: false });
  }
  return (
    <section className="panel">
      <h2>نام نمایشی</h2>
      <p className="muted">این نام زیر نظرها و پاسخ‌های شما دیده می‌شود. شماره موبایل یا ایمیل شما هرگز نمایش داده نمی‌شود.</p>
      <div className="inline">
        <input value={name} maxLength={30} placeholder={def || "نام نمایشی"} onChange={(e) => setName(e.target.value)} aria-label="نام نمایشی" />
        <button className="btn pri" onClick={save}>ذخیره</button>
      </div>
      {msg && <small role="status" style={msg.ok ? undefined : { color: "#ff8a8d" }} className={msg.ok ? "muted" : ""}>{msg.t}</small>}
    </section>
  );
}
