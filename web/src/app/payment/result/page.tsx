"use client";

import Link from "@/components/Link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

const MSG: Record<string, [string, string]> = {
  ok: ["پرداخت با موفقیت انجام شد", "دسترسی شما فعال شد. از کتابخانه یا صفحه محصول می‌توانید ادامه دهید."],
  canceled: ["پرداخت لغو شد", "مبلغی از حساب شما کسر نشده است."],
  failed: ["پرداخت تأیید نشد", "اگر مبلغی از حساب شما کسر شده، معمولاً تا ۷۲ ساعت به حسابتان برمی‌گردد."],
  invalid: ["درخواست پرداخت نامعتبر است", "این لینک قبلاً استفاده شده یا منقضی شده است."],
};

function Result() {
  const sp = useSearchParams();
  const st = sp.get("status") ?? "invalid";
  const [t, d] = MSG[st] ?? MSG.invalid;
  return (
    <section className="hero" style={{ marginTop: 20 }}>
      <h1 style={{ color: st === "ok" ? "var(--ac)" : undefined }}>{t}</h1>
      <p className="muted">{d}</p>
      {sp.get("pid") && <small className="muted">شماره پیگیری: {Number(sp.get("pid")).toLocaleString("fa-IR")}</small>}
      <div className="row-btns"><Link href="/library" className="btn pri">کتابخانه من</Link><Link href="/store" className="btn">فروشگاه</Link></div>
    </section>
  );
}

export default function PaymentResult() {
  return <Suspense fallback={null}><Result /></Suspense>;
}
