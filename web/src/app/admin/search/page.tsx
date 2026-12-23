"use client";

import { useCallback, useEffect, useState } from "react";
import { aDel, aGet, aPost, aPut } from "@/lib/admin";
import { Notice, Section } from "@/components/admin/ui";

type Stat = { q: string; n: number };
type Re = { state: string; total?: number; done?: number; error?: string; indexed?: number };
const fa = (n: number) => Number(n ?? 0).toLocaleString("fa-IR");

export default function SearchAdmin() {
  const [top, setTop] = useState<Stat[]>([]);
  const [zero, setZero] = useState<Stat[]>([]);
  const [re, setRe] = useState<Re>({ state: "idle" });
  const [groups, setGroups] = useState("");
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);

  const loadStats = useCallback(async () => {
    const d = await aGet<{ top: Stat[]; zero: Stat[] }>("/search/stats");
    setTop(d?.top ?? []); setZero(d?.zero ?? []);
  }, []);
  const loadRe = useCallback(async () => { const d = await aGet<Re>("/search/reindex"); if (d) setRe(d); }, []);

  useEffect(() => {
    loadStats(); loadRe();
    aGet<{ groups: string[][] }>("/search/synonyms").then((d) => setGroups((d?.groups ?? []).map((g) => g.join("، ")).join("\n")));
  }, [loadStats, loadRe]);

  useEffect(() => {
    if (re.state !== "running") return;
    const t = setInterval(loadRe, 3000);
    return () => clearInterval(t);
  }, [re.state, loadRe]);

  const say = (t: string, ok = true) => { setMsg(t); setBad(!ok); };

  async function saveSyn() {
    const g = groups.split("\n").map((l) => l.split(/[،,]/).map((x) => x.trim()).filter(Boolean)).filter((x) => x.length >= 2);
    const r = await aPut("/search/synonyms", { groups: g });
    say(r ? `${fa(g.length)} گروه مترادف ذخیره شد.` : "ذخیره ناموفق بود.", !!r);
  }

  const pct = re.total ? Math.min(100, Math.round(((re.done ?? 0) / re.total) * 100)) : 0;

  return (
    <>
      <Notice msg={msg} ok={!bad} />
      <Section title="ایندکس جست‌وجو">
        <p className="muted">
          وضعیت: {re.state === "running" ? "در حال بازسازی" : re.state === "done" ? "آماده" : re.state === "failed" ? "ناموفق" : "—"}
          {re.indexed !== undefined && ` · ${fa(re.indexed)} سند در ایندکس`}
        </p>
        {re.state === "running" && <progress value={pct} max={100} style={{ width: "100%" }} aria-label="پیشرفت" />}
        {re.state === "running" && <small className="muted">{fa(re.done ?? 0)} از {fa(re.total ?? 0)}</small>}
        {re.state === "failed" && <p style={{ color: "#ff8a8d" }}>{re.error}</p>}
        <div className="row-btns">
          <button className="btn pri" disabled={re.state === "running"} onClick={async () => {
            if (!confirm("همه آثار منتشرشده دوباره ایندکس شوند؟ جست‌وجو در این مدت کار می‌کند.")) return;
            const r = await aPost("/search/reindex"); say(r ? "بازسازی آغاز شد." : "آغاز نشد (شاید در حال اجراست).", !!r); loadRe();
          }}>بازسازی کامل ایندکس</button>
        </div>
        <p className="muted">ایندکس با انتشار و ویرایش هر اثر خودکار به‌روز می‌شود؛ بازسازی کامل فقط پس از تغییر مترادف‌ها یا به‌روزرسانی سامانه لازم است.</p>
      </Section>

      <Section title="مترادف‌ها">
        <p className="muted">هر خط یک گروه است؛ واژه‌ها را با ویرگول جدا کنید. مثال: «امام حسین، سیدالشهدا، ابا عبدالله». جست‌وجوی هر واژه، بقیه را هم پیدا می‌کند.</p>
        <textarea className="syn" rows={8} value={groups} onChange={(e) => setGroups(e.target.value)} aria-label="گروه‌های مترادف" />
        <div><button className="btn pri" onClick={saveSyn}>ذخیره مترادف‌ها</button></div>
      </Section>

      <div className="grid2">
        <Section title="جست‌وجوهای بدون نتیجه" actions={<button className="btn" onClick={async () => { if (confirm("آمار جست‌وجو پاک شود؟")) { await aDel("/search/stats"); loadStats(); } }}>پاک‌کردن آمار</button>}>
          <p className="muted">نشانه محتوای کم‌یافته یا نیاز به مترادف.</p>
          {zero.length === 0 && <p className="muted">موردی ثبت نشده است.</p>}
          {zero.map((s) => (
            <div key={s.q} className="inline"><span style={{ flex: 1 }}>{s.q}</span><small className="muted">{fa(s.n)} بار</small>
              <button className="btn" onClick={() => setGroups((g) => `${g}${g && !g.endsWith("\n") ? "\n" : ""}${s.q}، `)}>افزودن به مترادف‌ها</button></div>
          ))}
        </Section>
        <Section title="پرجست‌وجوترین عبارات">
          {top.length === 0 && <p className="muted">موردی ثبت نشده است.</p>}
          {top.map((s) => <div key={s.q} className="inline"><span style={{ flex: 1 }}>{s.q}</span><small className="muted">{fa(s.n)} بار</small></div>)}
        </Section>
      </div>
    </>
  );
}
