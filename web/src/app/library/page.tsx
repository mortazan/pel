"use client";

import Link from "@/components/Link";
import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { clientFetch, logout, refreshSession } from "@/lib/client";
import { detachPush } from "@/lib/push";
import MediaGrid from "@/components/MediaGrid";
import FeedTab from "@/components/library/FeedTab";
import FollowsTab from "@/components/library/FollowsTab";
import ProfileForm from "@/components/ProfileForm";
import PrivacySettings from "@/components/PrivacySettings";

type Lib = { favorites?: any[]; history?: any[]; bookmarks?: any[]; playlists?: any[]; follows?: any[] };
type Tab = "library" | "feed" | "follows" | "settings";
const TABS: [Tab, string][] = [["feed", "خوراک من"], ["library", "کتابخانه"], ["follows", "دنبال‌شده‌ها"], ["settings", "تنظیمات"]];

function LibraryView() {
  const r = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [lib, setLib] = useState<Lib | null>(null);
  const [follows, setFollows] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [later, setLater] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      if (!(await refreshSession())) { r.replace(`/login?next=${encodeURIComponent(path + (sp.toString() ? `?${sp}` : ""))}`); return; }
      const d = await clientFetch<Lib>("/me/library");
      if (!d) { r.replace("/login?next=/library"); return; }
      setLib(d);
      setFollows(d.follows?.length ?? 0);
      clientFetch<any[]>("/me/later").then((x) => setLater(x ?? []));
    })();
  }, [r]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!lib) return <p className="muted">در حال بارگذاری…</p>;

  const q = sp.get("tab");
  const tab: Tab = q === "feed" || q === "follows" || q === "library" || q === "settings" ? q : follows ? "feed" : "library";
  const go = (t: Tab) => r.replace(`${path}?tab=${t}`, { scroll: false });

  return (
    <>
      <div className="sec">
        <h2>حساب من</h2>
        <button className="btn" onClick={async () => { await detachPush(); await logout(); r.push("/"); }}>خروج</button>
      </div>
      <nav className="tabs" role="tablist" aria-label="بخش‌های حساب">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => go(k)} style={{ padding: "8px 14px", borderRadius: 10, color: tab === k ? "var(--ac)" : "var(--mut)", background: tab === k ? "#1d2c2b" : "none" }}>
            {l}{k === "follows" && follows ? ` (${follows.toLocaleString("fa-IR")})` : ""}
          </button>
        ))}
      </nav>

      {tab === "feed" && <FeedTab hasFollows={!!follows} />}
      {tab === "follows" && <FollowsTab onChange={setFollows} />}
      {tab === "settings" && <PrivacySettings />}
      {tab === "library" && (
        <>
          <MediaGrid title="ذخیره برای مشاهده بعد" items={later} />
          <MediaGrid title="علاقه‌مندی‌ها" items={lib.favorites ?? []} />
          <MediaGrid title="آخرین پخش‌ها" items={lib.history ?? []} />
          <section>
            <div className="sec"><h2>پلی‌لیست‌های من</h2></div>
            <div className="inline" style={{ marginBottom: 12 }}>
              <input placeholder="نام پلی‌لیست جدید…" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-label="نام پلی‌لیست" />
              <button className="btn pri" disabled={!newTitle.trim()} onClick={async () => {
                const c = await clientFetch<{ id: number }>("/me/playlists", { method: "POST", body: JSON.stringify({ title: newTitle }) });
                if (c?.id) r.push(`/playlists/${c.id}`);
              }}>ساخت</button>
            </div>
            <div className="arow">{(lib.playlists ?? []).map((p) => <Link key={p.id} href={`/playlists/${p.id}`} className="ar"><div><b>{p.title}</b><br /><small className="muted">{Number(p.items).toLocaleString("fa-IR")} اثر</small></div></Link>)}</div>
          </section>
          {!lib.favorites?.length && !lib.history?.length && <p className="muted">هنوز چیزی ذخیره نکرده‌اید.</p>}
          <ProfileForm />
        </>
      )}
    </>
  );
}

export default function Library() {
  return <Suspense fallback={null}><LibraryView /></Suspense>;
}
