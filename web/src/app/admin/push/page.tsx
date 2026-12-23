"use client";

import { useEffect, useState } from "react";
import { aGet } from "@/lib/admin";
import { Section } from "@/components/admin/ui";

type S = { subscriptions: number; users: number; sent_today: number; failed_today: number; vapid_ok: boolean; vapid_public: string };
const fa = (n: number) => Number(n ?? 0).toLocaleString("fa-IR");

export default function PushAdmin() {
  const [s, setS] = useState<S | null>(null);
  useEffect(() => { aGet<S>("/push/stats").then(setS); }, []);
  return (
    <Section title="اعلان وب">
      {!s ? <p className="muted">در حال بارگذاری…</p> : (
        <>
          <div className="stats">
            <div className="stat"><b>{fa(s.users)}</b><span>کاربر با اعلان فعال</span></div>
            <div className="stat"><b>{fa(s.subscriptions)}</b><span>دستگاه ثبت‌شده</span></div>
            <div className="stat"><b>{fa(s.sent_today)}</b><span>ارسال موفق امروز</span></div>
            <div className={`stat ${s.failed_today > 0 ? "warn" : ""}`}><b>{fa(s.failed_today)}</b><span>ارسال ناموفق امروز</span></div>
          </div>
          <p className={s.vapid_ok ? "muted" : ""} style={s.vapid_ok ? undefined : { color: "#ff8a8d" }}>
            {s.vapid_ok ? "کلید VAPID آماده است و در دیتابیس نگهداری می‌شود. آن را تغییر ندهید، چون همه اشتراک‌ها باطل می‌شوند." : "کلید VAPID ساخته نشد؛ لاگ API را ببینید."}
          </p>
          {s.vapid_public && <small className="muted" dir="ltr">{s.vapid_public}</small>}
          <p className="muted">انواع اعلان: آثار تازه (هنگام اولین انتشار، برای دنبال‌کنندگان)، شروع پخش زنده (برای دنبال‌کنندگان کانال؛ حداکثر هر ۳۰ دقیقه یک بار برای هر کانال) و مناسبت‌ها (شب قبل از رویداد، ساعت ۱۸ تا ۲۲ به وقت ایران؛ ارسال دستی از تب «مناسبت‌ها»).  آثاری که در ۹۰ ثانیه منتشر شوند در یک اعلان تجمیع می‌شوند و ساعت سکوت و سقف روزانه هر کاربر رعایت می‌شود. در صفحه ویرایش اثر می‌توانید هنگام انتشار، ارسال اعلان را خاموش کنید.</p>
        </>
      )}
    </Section>
  );
}
