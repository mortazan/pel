"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { aGet } from "@/lib/admin";
import Icon from "@/components/Icon";
import VisitChart from "@/components/admin/VisitChart";
import { trend, useVisits } from "@/components/admin/VisitStats";

// کاشی‌های وضعیت: آیکون، رنگ و مقصد هر کدام
const TILES: { k: string; label: string; icon: string; tone: string; href?: string; warn?: boolean }[] = [
  { k: "published", label: "آثار منتشرشده", icon: "layers", tone: "t-gold", href: "/admin/media?status=published" },
  { k: "drafts", label: "پیش‌نویس", icon: "edit", tone: "t-blue", href: "/admin/media?status=draft" },
  { k: "failed", label: "پردازش ناموفق", icon: "alert", tone: "t-rose", href: "/admin/media?status=failed", warn: true },
  { k: "users", label: "کاربران", icon: "users", tone: "t-violet", href: "/admin/users" },
  { k: "pending_comments", label: "نظرات در انتظار", icon: "comment", tone: "t-amber", href: "/admin/moderation", warn: true },
  { k: "lyrics_need_review", label: "متن نیازمند بررسی", icon: "text", tone: "t-teal", href: "/admin/media" },
  { k: "publish_pending", label: "انتشار در صف", icon: "send", tone: "t-green", href: "/admin/publish" },
  { k: "new_orders", label: "سفارش‌های جدید", icon: "cart", tone: "t-gold", href: "/admin/orders", warn: true },
];
const AUDIT: { k: string; label: string; icon: string }[] = [
  { k: "no_description", label: "بدون توضیح", icon: "text" }, { k: "no_cover", label: "بدون کاور", icon: "image" },
  { k: "no_artist", label: "بدون مداح", icon: "mic" }, { k: "no_category", label: "بدون دسته", icon: "grid" },
  { k: "audio_without_lyrics", label: "صوت بدون متن", icon: "audio" }, { k: "duplicate_titles", label: "عنوان تکراری", icon: "layers" },
  { k: "images_without_alt", label: "تصویر بدون Alt", icon: "eye" },
];
const QUICK: [string, string, string][] = [
  ["/admin/media/new", "آپلود اثر", "upload"], ["/admin/playlists", "لیست پخش", "queue"], ["/admin/reels", "ریلز", "reels"],
  ["/admin/events", "تقویم", "cal"], ["/admin/push", "ارسال اعلان", "bell"], ["/admin/live", "پخش زنده", "live"],
];

const fa = (v: unknown) => Number(v ?? 0).toLocaleString("fa-IR");

export default function Dashboard() {
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [audit, setAudit] = useState<Record<string, number> | null>(null);
  const { d: vis } = useVisits(14);
  useEffect(() => { aGet("/stats").then(setStats); aGet("/seo/audit").then(setAudit); }, []);
  const s = vis?.summary;
  const pvT = s ? trend(s.pv_today, s.pv_yesterday) : null;
  const uvT = s ? trend(s.uv_today, s.uv_yesterday) : null;
  const hour = new Date().getHours();
  const hello = hour < 12 ? "صبح بخیر" : hour < 17 ? "روز بخیر" : "عصر بخیر";
  const today = new Date().toLocaleDateString("fa-IR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="dash">
      <header className="dash-hero">
        <div>
          <small>{today}</small>
          <h1>{hello}، به پنل مدیریت خوش آمدید</h1>
          <p className="muted">نمای سریع وضعیت سایت، بازدیدها و کارهای در انتظار.</p>
        </div>
        <div className="dash-q">
          {QUICK.map(([h, l, i]) => <Link key={h} href={h} className="qa"><span><Icon name={i} size={18} /></span>{l}</Link>)}
        </div>
      </header>

      <div className="tiles big">
        <Link href="/admin/stats" className="tile t-gold hero-t">
          <span className="tile-ic"><Icon name="eye" size={22} /></span>
          <div className="tile-t">
            <small>بازدید امروز</small><b>{s ? fa(s.pv_today) : "…"}</b>
            <em>{pvT && <span className={pvT.up ? "up" : "down"}>{pvT.txt}</span>}{s ? `دیروز ${fa(s.pv_yesterday)}` : ""}</em>
          </div>
          {vis && <div className="tile-spark"><VisitChart data={vis.series.map((x) => ({ ...x, visitors: 0, plays: 0 }))} height={70} compact /></div>}
        </Link>
        <Link href="/admin/stats" className="tile t-blue hero-t">
          <span className="tile-ic"><Icon name="users" size={22} /></span>
          <div className="tile-t">
            <small>بازدیدکننده امروز</small><b>{s ? fa(s.uv_today) : "…"}</b>
            <em>{uvT && <span className={uvT.up ? "up" : "down"}>{uvT.txt}</span>}{s ? `پخش امروز ${fa(s.plays_today)}` : ""}</em>
          </div>
          {vis && <div className="tile-spark"><VisitChart data={vis.series.map((x) => ({ ...x, pageviews: 0, plays: 0 }))} height={70} compact /></div>}
        </Link>
      </div>

      <section className="panel">
        <div className="panel-h"><h2><Icon name="grid" size={17} />وضعیت کلی</h2><Link href="/admin/media/new" className="btn pri sm"><Icon name="plus" size={15} />آپلود اثر جدید</Link></div>
        <div className="tiles">
          {TILES.map((t) => {
            const v = Number(stats?.[t.k] ?? 0);
            const body = (
              <>
                <span className="tile-ic"><Icon name={t.icon} size={20} /></span>
                <div className="tile-t"><small>{t.label}</small><b>{stats ? fa(v) : "…"}</b></div>
                {t.warn && v > 0 && <i className="tile-dot" aria-label="نیازمند رسیدگی" />}
              </>
            );
            return t.href ? <Link key={t.k} href={t.href} className={`tile ${t.tone}`}>{body}</Link> : <div key={t.k} className={`tile ${t.tone}`}>{body}</div>;
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-h"><h2><Icon name="chart" size={17} />روند بازدید ۱۴ روز اخیر</h2><Link href="/admin/stats" className="btn sm">آمار کامل</Link></div>
        {vis ? <VisitChart data={vis.series} height={220} /> : <p className="muted">در حال بارگذاری…</p>}
      </section>

      <section className="panel">
        <div className="panel-h"><h2><Icon name="shield" size={17} />ممیزی سئو و کیفیت محتوا</h2></div>
        <div className="tiles sm">
          {AUDIT.map((a) => {
            const v = Number(audit?.[a.k] ?? 0);
            return (
              <div key={a.k} className={`tile ${v > 0 ? "t-amber warn" : "t-green"}`}>
                <span className="tile-ic"><Icon name={v > 0 ? a.icon : "check"} size={17} /></span>
                <div className="tile-t"><small>{a.label}</small><b>{audit ? fa(v) : "…"}</b></div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
