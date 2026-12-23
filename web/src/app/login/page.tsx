"use client";

import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/Link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiPost, refreshSession } from "@/lib/client";

const PHONE_RE = /^09\d{9}$/;

// اعداد فارسی و عربی را به لاتین تبدیل می‌کند
const toLatin = (s: string) =>
  s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

function normalizePhone(v: string) {
  let s = toLatin(v).replace(/\D/g, "");
  if (s.startsWith("0098")) s = "0" + s.slice(4);
  else if (s.startsWith("98") && s.length === 12) s = "0" + s.slice(2);
  else if (s.startsWith("9") && s.length === 10) s = "0" + s;
  return s;
}

// فقط مسیرهای داخلی سایت مجاز است (جلوگیری از Open Redirect)
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/library");

const reqMsg: Record<number, string> = {
  0: "ارتباط با سرور برقرار نشد.",
  400: "شماره موبایل نامعتبر است.",
  429: "تعداد درخواست‌ها زیاد است؛ چند دقیقه بعد دوباره تلاش کنید.",
  502: "ارسال پیامک ناموفق بود؛ کمی بعد دوباره تلاش کنید.",
  503: "سرویس پیامک در حال حاضر در دسترس نیست.",
};
const verMsg: Record<number, string> = {
  0: "ارتباط با سرور برقرار نشد.",
  401: "کد نامعتبر یا منقضی شده است.",
  429: "تعداد تلاش‌ها زیاد است؛ کد جدید دریافت کنید.",
};

function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const submitted = useRef(false);

  const p = normalizePhone(phone);

  // شمارش معکوس ارسال مجدد
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  useEffect(() => { inputRef.current?.focus(); }, [step]);

  // پر شدن خودکار کد از پیامک (Web OTP) در مرورگرهای پشتیبان
  useEffect(() => {
    if (step !== "code" || !("OTPCredential" in window)) return;
    const ac = new AbortController();
    (navigator.credentials as any)
      .get({ otp: { transport: ["sms"] }, signal: ac.signal })
      .then((o: any) => { if (o?.code) setCode(toLatin(o.code)); })
      .catch(() => {});
    return () => ac.abort();
  }, [step]);

  const requestCode = useCallback(async () => {
    if (!PHONE_RE.test(p)) { setErr(reqMsg[400]); return; }
    setBusy(true); setErr("");
    const r = await apiPost("/auth/phone/request", { phone: p });
    setBusy(false);
    if (r.ok) { setStep("code"); setCode(""); setLeft(60); submitted.current = false; }
    else setErr(reqMsg[r.status] ?? "خطای نامشخص؛ دوباره تلاش کنید.");
  }, [p]);

  const verify = useCallback(async (c: string) => {
    if (submitted.current) return;
    submitted.current = true;
    setBusy(true); setErr("");
    const r = await apiPost("/auth/phone/verify", { phone: p, code: c });
    if (r.ok) {
      await refreshSession();
      router.replace(next);
      return;
    }
    setBusy(false);
    submitted.current = false;
    setCode("");
    setErr(verMsg[r.status] ?? "ورود ناموفق بود.");
  }, [p, next, router]);

  // ارسال خودکار بعد از وارد شدن ۶ رقم
  useEffect(() => {
    if (step === "code" && code.length === 6 && !busy) verify(code);
  }, [code, step, busy, verify]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (step === "phone") requestCode();
    else if (code.length === 6) verify(code);
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <h1 style={{ fontSize: 20 }}>ورود یا ثبت‌نام</h1>

      {step === "phone" ? (
        <>
          <p className="muted">شماره موبایل خود را وارد کنید تا کد تأیید برایتان پیامک شود.</p>
          <input ref={inputRef} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="09123456789"
            value={phone} onChange={(e) => setPhone(toLatin(e.target.value))} aria-label="شماره موبایل" aria-invalid={!!err} />
          <button className="btn pri" disabled={busy || p.length < 11} style={{ justifyContent: "center" }}>
            {busy ? "در حال ارسال…" : "دریافت کد"}
          </button>
        </>
      ) : (
        <>
          <p className="muted">کد ۶ رقمی ارسال‌شده به <span dir="ltr">{p}</span> را وارد کنید.</p>
          <input ref={inputRef} className="otp" type="text" inputMode="numeric" autoComplete="one-time-code" dir="ltr"
            maxLength={6} placeholder="······" value={code} disabled={busy}
            onChange={(e) => setCode(toLatin(e.target.value).replace(/\D/g, "").slice(0, 6))} aria-label="کد تأیید" aria-invalid={!!err} />
          <button className="btn pri" disabled={busy || code.length < 6} style={{ justifyContent: "center" }}>
            {busy ? "در حال بررسی…" : "ورود"}
          </button>
          <button type="button" className="btn" disabled={busy || left > 0} onClick={requestCode} style={{ justifyContent: "center" }}>
            {left > 0 ? `ارسال مجدد کد تا ${left.toLocaleString("fa-IR")} ثانیه دیگر` : "ارسال مجدد کد"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => { setStep("phone"); setErr(""); }} style={{ justifyContent: "center" }}>
            تغییر شماره
          </button>
        </>
      )}

      <p role="alert" aria-live="polite" style={{ color: "#ff8a8d", minHeight: 22 }}>{err}</p>
      <p style={{ fontSize: 12 }}><Link href={`/login/email?next=${encodeURIComponent(next)}`} className="muted">ورود مدیران با ایمیل و رمز</Link></p>
      <p className="muted" style={{ fontSize: 12 }}>با ورود، قوانین و حریم خصوصی Plan3 را می‌پذیرید.</p>
    </form>
  );
}

export default function LoginPage() {
  return <Suspense fallback={null}><LoginForm /></Suspense>;
}
