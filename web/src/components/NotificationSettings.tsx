"use client";

import { useCallback, useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { disablePush, enablePush, pushState, PushState } from "@/lib/push";

type Prefs = { enabled: boolean; quiet: boolean; max_per_day: number; feed: boolean; live: boolean; replies: boolean; reels: boolean; events: "all" | "followed" | "off"; devices: number };
const MSG: Record<PushState, string> = {
  unsupported: "این مرورگر از اعلان وب پشتیبانی نمی‌کند.",
  "ios-install": "در آیفون و آیپد، ابتدا سایت را به صفحه اصلی اضافه کنید (دکمه اشتراک ← افزودن به صفحه اصلی) و از همان آیکن باز کنید.",
  denied: "نمایش اعلان برای این سایت در مرورگر مسدود شده است. از تنظیمات سایت در مرورگر، اجازه اعلان را فعال کنید.",
  off: "اعلان روی این دستگاه خاموش است.",
  on: "اعلان روی این دستگاه فعال است.",
};

export default function NotificationSettings() {
  const [st, setSt] = useState<PushState | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const s = await pushState();
    setSt(s.state);
    const p = await clientFetch<Prefs>("/me/push/prefs");
    if (p) setPrefs(p);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (patch: Partial<Prefs>) => {
    if (!prefs) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    const r = await clientFetch<Prefs>("/me/push/prefs", { method: "PUT", body: JSON.stringify({ enabled: next.enabled, quiet: next.quiet, max_per_day: next.max_per_day, feed: next.feed, live: next.live, replies: next.replies, reels: next.reels, events: next.events }) });
    if (!r) setMsg("ذخیره تنظیمات ناموفق بود.");
  };

  if (st === null) return null;
  return (
    <section className="panel" aria-label="اعلان آثار تازه">
      <h2>اعلان آثار تازه</h2>
      <p className={st === "on" ? "" : "muted"}>{MSG[st]}</p>
      {msg && <p role="status" className="muted">{msg}</p>}
      <div className="row-btns">
        {(st === "off") && <button className="btn pri" disabled={busy} onClick={async () => { setBusy(true); setMsg(""); const r = await enablePush(); setBusy(false); if (!r.ok) setMsg(r.error ?? ""); load(); }}>فعال‌سازی روی این دستگاه</button>}
        {st === "on" && (
          <>
            <button className="btn" disabled={busy} onClick={async () => { setBusy(true); const r = await clientFetch("/me/push/test", { method: "POST" }); setBusy(false); setMsg(r ? "اعلان آزمایشی فرستاده شد." : "ارسال ناموفق بود (سرویس اعلان مرورگر یا سرور در دسترس نیست)."); }}>ارسال اعلان آزمایشی</button>
            <button className="btn" disabled={busy} onClick={async () => { setBusy(true); await disablePush(); setBusy(false); load(); }}>خاموش کردن روی این دستگاه</button>
          </>
        )}
      </div>
      {prefs && (st === "on" || prefs.devices > 0) && (
        <div className="grid2">
          <label className="chk"><input type="checkbox" checked={prefs.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> دریافت اعلان (کلید اصلی، همه دستگاه‌ها)</label>
          <label className="chk"><input type="checkbox" checked={prefs.feed} disabled={!prefs.enabled} onChange={(e) => save({ feed: e.target.checked })} /> آثار تازه دنبال‌شده‌ها</label>
          <label className="chk"><input type="checkbox" checked={prefs.live} disabled={!prefs.enabled} onChange={(e) => save({ live: e.target.checked })} /> شروع پخش زنده کانال‌های دنبال‌شده</label>
          <label className="chk"><input type="checkbox" checked={prefs.reels} disabled={!prefs.enabled} onChange={(e) => save({ reels: e.target.checked })} /> ریلز تازه مداحان دنبال‌شده</label>
          <label className="chk"><input type="checkbox" checked={prefs.replies} disabled={!prefs.enabled} onChange={(e) => save({ replies: e.target.checked })} /> پاسخ به نظرهای من</label>
          <label className="fld"><span>مناسبت‌ها (شب قبل)</span>
            <select value={prefs.events} disabled={!prefs.enabled} onChange={(e) => save({ events: e.target.value as Prefs["events"] })}>
              <option value="all">همه مناسبت‌ها</option><option value="followed">فقط موضوع‌های دنبال‌شده</option><option value="off">خاموش</option>
            </select>
          </label>
          <label className="chk"><input type="checkbox" checked={prefs.quiet} disabled={!prefs.enabled} onChange={(e) => save({ quiet: e.target.checked })} /> ساعت سکوت ۲۳ تا ۷ (آثار تازه و پاسخ‌ها صبح می‌آیند؛ پخش زنده و مناسبت در این ساعت‌ها ارسال نمی‌شود)</label>
          <label className="fld"><span>حداکثر اعلان آثار تازه در روز</span>
            <select value={prefs.max_per_day} disabled={!prefs.enabled} onChange={(e) => save({ max_per_day: +e.target.value })}>
              {[1, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n.toLocaleString("fa-IR")}</option>)}
            </select>
          </label>
        </div>
      )}
      <small className="muted">آثار تازه‌ای که در بازه کوتاهی منتشر شوند، در یک اعلان تجمیع می‌شوند؛ اعلان پخش زنده حداکثر ۳ بار در روز و مناسبت‌ها حداکثر ۳ بار در روز ارسال می‌شود. اعلان‌ها از طریق سرویس اعلان مرورگر شما (گوگل، موزیلا یا اپل) تحویل داده می‌شود.</small>
    </section>
  );
}
