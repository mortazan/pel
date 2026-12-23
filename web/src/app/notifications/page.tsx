"use client";

import Link from "@/components/Link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientFetch, refreshSession } from "@/lib/client";

type N = { id: number; kind: string; title: string; body: string; url: string; read: boolean; created_at: string };
type Resp = { items: N[]; next_cursor: number | null; unread: number };

const KIND: Record<string, string> = { reply: "پاسخ", comment: "نظر", live: "پخش زنده", event: "مناسبت", reel: "ریلز", order_created: "سفارش", order_updated: "سفارش", payment_ok: "پرداخت" };
const fa = (n: number) => n.toLocaleString("fa-IR");

function ago(iso: string) {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("fa", { numeric: "auto" });
  if (a < 60) return "همین الان";
  if (a < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (a < 86400 * 14) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString("fa-IR");
}

export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<N[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [unread, setUnread] = useState(0);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  const publish = (n: number) => { setUnread(n); window.dispatchEvent(new CustomEvent("p3-notif-count", { detail: n })); };

  const load = useCallback(async (cursor?: number) => {
    setLoading(true);
    const q = new URLSearchParams({ filter });
    if (cursor) q.set("cursor", String(cursor));
    const d = await clientFetch<Resp>(`/me/notifications?${q}`);
    setLoading(false);
    if (!d) return;
    setItems((p) => (cursor ? [...p, ...d.items] : d.items));
    setNext(d.next_cursor);
    publish(d.unread);
  }, [filter]);

  useEffect(() => {
    refreshSession().then((ok) => { if (!ok) router.replace("/login?next=/notifications"); else setReady(true); });
  }, [router]);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  async function open(n: N) {
    if (!n.read) {
      setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      publish(Math.max(0, unread - 1));
      clientFetch("/me/notifications/read", { method: "POST", body: JSON.stringify({ ids: [n.id] }) });
    }
    if (n.url) router.push(n.url);
  }
  async function readAll() {
    await clientFetch("/me/notifications/read", { method: "POST", body: JSON.stringify({ all: true }) });
    setItems((l) => l.map((x) => ({ ...x, read: true })));
    publish(0);
  }
  async function remove(n: N) {
    setItems((l) => l.filter((x) => x.id !== n.id));
    if (!n.read) publish(Math.max(0, unread - 1));
    clientFetch(`/me/notifications/${n.id}`, { method: "DELETE" });
  }
  async function clearRead() {
    if (!confirm("همه اعلان‌های خوانده‌شده پاک شوند؟")) return;
    await clientFetch("/me/notifications", { method: "DELETE" });
    load();
  }

  if (!ready) return <p className="muted">در حال بارگذاری…</p>;
  return (
    <>
      <div className="sec">
        <h2>اعلان‌ها{unread > 0 ? ` (${fa(unread)} خوانده‌نشده)` : ""}</h2>
        <div className="row-btns">
          <select value={filter} onChange={(e) => setFilter(e.target.value as "all" | "unread")} aria-label="فیلتر اعلان‌ها">
            <option value="all">همه</option><option value="unread">خوانده‌نشده</option>
          </select>
          <button className="btn" onClick={readAll} disabled={unread === 0}>همه را خوانده کن</button>
          <button className="btn" onClick={clearRead}>پاک کردن خوانده‌شده‌ها</button>
        </div>
      </div>

      {!loading && items.length === 0 && (
        <section className="panel">
          <b>{filter === "unread" ? "اعلان خوانده‌نشده‌ای ندارید." : "هنوز اعلانی ندارید."}</b>
          <p className="muted">پاسخ به نظرها، شروع پخش زنده کانال‌های دنبال‌شده، مناسبت‌ها و وضعیت سفارش‌ها اینجا نمایش داده می‌شود.</p>
        </section>
      )}

      <ul className="nt-list">
        {items.map((n) => (
          <li key={n.id} className={`nt ${n.read ? "" : "unread"}`}>
            <button className="nt-main" onClick={() => open(n)}>
              {!n.read && <i className="nt-dot" aria-label="خوانده‌نشده" />}
              <span className="nt-kind">{KIND[n.kind] ?? "اعلان"}</span>
              <b>{n.title}</b>
              {n.body && <span className="muted nt-body">{n.body}</span>}
              <small className="muted">{ago(n.created_at)}</small>
            </button>
            <button className="linkbtn" onClick={() => remove(n)} aria-label="حذف اعلان">حذف</button>
          </li>
        ))}
      </ul>
      {loading && <p className="muted">در حال بارگذاری…</p>}
      {next && !loading && <p><button className="btn" onClick={() => load(next)}>بیشتر</button></p>}
      <p className="muted" style={{ marginTop: 20 }}>اعلان‌ها ۹۰ روز نگه‌داری می‌شوند. برای دریافت اعلان در مرورگر، از <Link href="/library?tab=follows">تنظیمات اعلان</Link> استفاده کنید.</p>
    </>
  );
}
