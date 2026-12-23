"use client";

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiPost, refreshSession } from "@/lib/client";

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/admin");

function Form() {
  const r = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const res = await apiPost("/auth/login", { email, password: pw });
    if (res.ok) { await refreshSession(); r.replace(next); return; }
    setBusy(false);
    setErr(res.status === 429 ? "تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره امتحان کنید." : "ایمیل یا رمز عبور اشتباه است.");
  }

  return (
    <form className="form" onSubmit={submit}>
      <h1 style={{ fontSize: 20 }}>ورود مدیران</h1>
      <input type="email" autoComplete="username" placeholder="ایمیل" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="ایمیل" required />
      <input type="password" autoComplete="current-password" placeholder="رمز عبور" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="رمز عبور" required />
      <button className="btn pri" disabled={busy} style={{ justifyContent: "center" }}>{busy ? "در حال ورود…" : "ورود"}</button>
      <p role="alert" style={{ color: "#ff8a8d", minHeight: 22 }}>{err}</p>
    </form>
  );
}

export default function EmailLogin() {
  return <Suspense fallback={null}><Form /></Suspense>;
}
