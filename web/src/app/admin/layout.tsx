"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { isAdmin, refreshSession } from "@/lib/client";
import Icon from "@/components/Icon";

// گروه‌بندی بخش‌ها بر اساس کاری که مدیر انجام می‌دهد
const groups: { title: string; items: [string, string, string][] }[] = [
  { title: "نمای کلی", items: [["/admin", "داشبورد", "grid"], ["/admin/stats", "آمار بازدید", "chart"]] },
  { title: "محتوا", items: [["/admin/media", "آثار", "layers"], ["/admin/media/new", "آپلود اثر", "upload"], ["/admin/library", "مدیریت رسانه", "folder"], ["/admin/reels", "ریلز", "reels"], ["/admin/playlists", "لیست‌های پخش", "queue"], ["/admin/tags", "برچسب‌ها", "tag"], ["/admin/events", "تقویم مناسبتی", "cal"]] },
  { title: "دسته‌بندی آثار", items: [["/admin/madahan", "مداحان", "mic"], ["/admin/sokhanranan", "سخنرانان", "users"], ["/admin/poets", "شاعران", "edit"], ["/admin/occasions", "مناسبت‌ها", "sparkle"], ["/admin/styles", "سبک‌ها", "audio"], ["/admin/speech-topics", "موضوعات سخنرانی", "text"], ["/admin/hayats", "هیئت‌ها", "home"], ["/admin/profiles", "صفحات اختصاصی", "star"], ["/admin/people", "سایر دسته‌ها", "list"], ["/admin/pages", "برگه‌ها (چینش)", "doc"]] },
  { title: "ارتباط با مخاطب", items: [["/admin/live", "پخش زنده", "live"], ["/admin/publish", "انتشار در شبکه‌ها", "send"], ["/admin/push", "اعلان‌ها", "bell"], ["/admin/moderation", "نظرات و گزارش‌ها", "comment"]] },
  { title: "کسب‌وکار", items: [["/admin/orders", "سفارش‌ها", "cart"], ["/admin/users", "کاربران", "user"], ["/admin/search", "جست‌وجو", "search"]] },
];

const isOn = (path: string, href: string) =>
  href === "/admin" ? path === href : path === href || (path.startsWith(href + "/") && href !== "/admin/media");

export default function AdminLayout({ children }: { children: ReactNode }) {
  const r = useRouter();
  const path = usePathname();
  const [ok, setOk] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    refreshSession().then(() => {
      if (isAdmin()) setOk(true);
      else r.replace("/login?next=/admin");
    });
  }, [r]);
  useEffect(() => { setOpen(false); }, [path]);

  if (!ok) return <p className="muted adm-wait">در حال بررسی دسترسی…</p>;
  const cur = groups.flatMap((g) => g.items).find(([h]) => isOn(path, h));
  const current = cur?.[1] ?? "مدیریت";
  return (
    <div className="adm">
      <header className="adm-bar">
        <button className="adm-menu btn" aria-expanded={open} aria-controls="adm-nav" onClick={() => setOpen((v) => !v)}>
          <Icon name="list" size={18} /> منو
        </button>
        <b className="adm-cur">{cur && <Icon name={cur[2]} size={18} />}{current}</b>
        <Link href="/" className="btn adm-back"><Icon name="globe" size={16} />مشاهده سایت</Link>
      </header>
      {open && <button className="adm-scrim" aria-label="بستن منو" onClick={() => setOpen(false)} />}
      <aside id="adm-nav" className={`adm-side ${open ? "open" : ""}`} aria-label="بخش‌های مدیریت">
        <Link href="/admin" className="adm-brand"><span className="logo"><span>P۳</span></span><div><b>پنل مدیریت</b><small>Plan3</small></div></Link>
        {groups.map((g) => (
          <nav key={g.title} className="adm-grp" aria-label={g.title}>
            <h3>{g.title}</h3>
            {g.items.map(([href, label, icon]) => {
              const on = isOn(path, href);
              return <Link key={href} href={href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}><Icon name={icon} size={17} /><span>{label}</span></Link>;
            })}
          </nav>
        ))}
        <Link href="/" className="adm-exit"><Icon name="out" size={16} />بازگشت به سایت</Link>
      </aside>
      <div className="adm-main">{children}</div>
    </div>
  );
}
