import type { Metadata } from "next";
import Link from "@/components/Link";
import { apiGet } from "@/lib/server";

export const revalidate = 300;
export const metadata: Metadata = { title: "برچسب‌ها", alternates: { canonical: "/tags" } };

const GROUPS: [string, string][] = [["occasion", "مناسبت"], ["topic", "موضوع"], ["person", "شخصیت‌ها"], ["mood", "حال‌وهوا"], ["style", "سبک"], ["place", "مکان"]];

export default async function TagsPage() {
  const tags = (await apiGet<any[]>("/tags?limit=200", 300)) ?? [];
  const max = Math.max(1, ...tags.map((t) => Number(t.count)));
  return (
    <>
      <header className="page-h"><h1>برچسب‌ها</h1><p className="muted">با برچسب، سریع‌تر به اثر مناسب می‌رسید.</p></header>
      {GROUPS.map(([g, label]) => {
        const list = tags.filter((t) => t.grp === g);
        if (!list.length) return null;
        return (
          <section key={g}>
            <div className="sec"><h2>{label}</h2></div>
            <div className="chips tagrow wrap">
              {list.map((t) => (
                <Link key={t.slug} href={`/tags/${encodeURIComponent(t.slug)}`} className="chip tag" style={{ fontSize: `${13 + Math.round((Number(t.count) / max) * 4)}px` }}>
                  {t.name}<small>{Number(t.count).toLocaleString("fa-IR")}</small>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      {!tags.length && <p className="muted">هنوز برچسبی ثبت نشده است.</p>}
    </>
  );
}
