"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import { setLearnLocal } from "@/lib/privacy";
import { clearSeen } from "@/lib/interests";

type P = { learn_activity: boolean; reel_views: number };
const fa = (n: number) => Number(n).toLocaleString("fa-IR");

// تنظیمات «حریم خصوصی و پیشنهادها»: کلید یادگیری از رفتار + پاک کردن سابقه تماشای ریلز
export default function PrivacySettings() {
  const [p, setP] = useState<P | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { clientFetch<P>("/me/privacy").then((d) => { if (d) { setP(d); setLearnLocal(d.learn_activity); } }); }, []);
  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg((m) => (m === t ? "" : m)), 3500); };

  async function toggle(on: boolean) {
    if (!p) return;
    setBusy(true);
    const r = await clientFetch(`/me/privacy`, { method: "PUT", body: JSON.stringify({ learn_activity: on }) });
    setBusy(false);
    if (!r) { say("ذخیره نشد؛ دوباره تلاش کنید."); return; }
    setP({ ...p, learn_activity: on });
    setLearnLocal(on);
    if (!on) clearSeen();
    say(on ? "یادگیری روشن شد." : "یادگیری خاموش شد؛ از این پس تماشا ثبت نمی‌شود.");
  }
  async function clear() {
    if (!p || !confirm("سابقه تماشای ریلز پاک شود؟ پیشنهادها از نو ساخته می‌شود.")) return;
    setBusy(true);
    const r = await clientFetch(`/me/reel-history`, { method: "DELETE" });
    setBusy(false);
    if (!r) { say("پاک نشد؛ دوباره تلاش کنید."); return; }
    setP({ ...p, reel_views: 0 });
    say("سابقه تماشای ریلز پاک شد.");
  }

  if (!p) return <p className="muted">در حال بارگذاری…</p>;
  return (
    <section className="panel" aria-label="حریم خصوصی و پیشنهادها">
      <h2>حریم خصوصی و پیشنهادها</h2>
      <label className="chk" style={{ alignItems: "flex-start" }}>
        <input type="checkbox" checked={p.learn_activity} disabled={busy} onChange={(e) => toggle(e.target.checked)} aria-describedby="learn-help" />
        <span><b>یادگیری از تماشا و شنیدن من</b></span>
      </label>
      <p id="learn-help" className="muted" style={{ marginTop: 6 }}>
        {p.learn_activity
          ? "پیشنهادها از ریلزهایی که می‌بینید و آثاری که پخش می‌کنید یاد می‌گیرند."
          : "خاموش است: تماشای ریلز ثبت نمی‌شود و تاریخچه پخش و سابقه تماشا در پیشنهادها استفاده نمی‌شود."}
        {" "}دنبال کردن، علاقه‌مندی، لایک و «دوست دارم / ندارم» همچنان کار می‌کنند. «آخرین پخش‌ها» در کتابخانه جدا است و با کلید بالا تغییر نمی‌کند.
      </p>
      <p className="muted">سابقه تماشای ذخیره‌شده‌ی ریلز: {fa(p.reel_views)} مورد</p>
      <div className="row-btns">
        <button className="btn" disabled={busy || p.reel_views === 0} onClick={clear}>پاک کردن سابقه تماشای ریلز</button>
        <Link className="btn" href="/for-you">دیدن پیشنهادها</Link>
      </div>
      {msg && <small role="status" className="muted">{msg}</small>}
    </section>
  );
}
