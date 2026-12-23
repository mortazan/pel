"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { clientFetch } from "@/lib/client";
import NotificationSettings from "@/components/NotificationSettings";

type F = { type: string; id: number; slug: string; name: string; avatar_url: string };
const GROUPS: { title: string; types: string[]; href: (f: F) => string; find?: string }[] = [
  { title: "مداحان", types: ["artist"], href: (f) => `/artists/${f.slug}`, find: "/artists" },
  { title: "شاعران", types: ["poet"], href: (f) => `/poets/${f.slug}`, find: "/poets" },
  { title: "هیئت‌ها", types: ["hayat"], href: (f) => `/heyat-ha/${f.slug}`, find: "/hayats" },
  { title: "کانال‌های پخش زنده", types: ["channel"], href: (f) => `/live/${f.slug}`, find: "/live" },
  { title: "موضوع‌ها و مناسبت‌ها", types: ["topic", "style", "occasion"], href: (f) => `/categories/${f.slug}` },
];

export default function FollowsTab({ onChange }: { onChange?: (n: number) => void }) {
  const [list, setList] = useState<F[] | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => { clientFetch<F[]>("/me/follows/details").then((d) => { setList(d ?? []); onChange?.((d ?? []).length); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function unfollow(f: F) {
    setErr("");
    const r = await clientFetch(`/follow/${f.type}/${f.id}`, { method: "DELETE" });
    if (!r) { setErr("حذف ناموفق بود."); return; }
    const next = (list ?? []).filter((x) => !(x.type === f.type && x.id === f.id));
    setList(next); onChange?.(next.length);
  }

  if (list === null) return <p className="muted">در حال بارگذاری…</p>;
  const settings = <NotificationSettings />;
  if (list.length === 0) {
    return (
      <>
      {settings}
      <section className="panel">
        <b>هنوز چیزی را دنبال نمی‌کنید</b>
        <p className="muted">از صفحه هر مداح، شاعر، هیئت یا موضوع، دکمه «دنبال کردن» را بزنید.</p>
        <div className="row-btns"><Link className="btn" href="/artists">مداحان</Link><Link className="btn" href="/poets">شاعران</Link><Link className="btn" href="/hayats">هیئت‌ها</Link></div>
      </section>
      </>
    );
  }
  return (
    <>
      {settings}
      {err && <p role="alert" style={{ color: "#ff8a8d" }}>{err}</p>}
      {GROUPS.map((g) => {
        const items = list.filter((f) => g.types.includes(f.type));
        if (!items.length) return null;
        return (
          <section key={g.title}>
            <div className="sec"><h2>{g.title} ({items.length.toLocaleString("fa-IR")})</h2>{g.find && <Link href={g.find}>یافتن بیشتر ‹</Link>}</div>
            <div className="arow">
              {items.map((f) => (
                <div key={`${f.type}-${f.id}`} className="ar" style={{ justifyContent: "space-between" }}>
                  <Link href={g.href(f)} className="fol-link">
                    <div className={`cv g${(f.id % 5) + 1}`} style={f.avatar_url ? { backgroundImage: `url(${f.avatar_url})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined} />
                    <b>{f.name}</b>
                  </Link>
                  <button className="btn" onClick={() => unfollow(f)} aria-label={`لغو دنبال کردن ${f.name}`}>لغو</button>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}
