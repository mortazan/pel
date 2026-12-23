import Link from "@/components/Link";
import { apiGet } from "@/lib/server";

export const revalidate = 120;
export const metadata = { title: "مجموعه‌های موضوعی", description: "پلی‌لیست‌های هوشمند مناسبتی، مداحی و سخنرانی" };

export default async function Collections() {
  const lists = (await apiGet<{ id: number; slug: string; title: string; cover_url?: string }[]>("/playlists/smart", 120)) ?? [];
  return (
    <>
      <div className="sec"><h2>مجموعه‌های موضوعی</h2></div>
      {lists.length === 0 && <p className="muted">هنوز مجموعه‌ای ساخته نشده است.</p>}
      <div className="row">
        {lists.map((l) => (
          <Link key={l.slug} href={`/collections/${l.slug}`} className="card">
            <div className={`th g${(l.id % 5) + 1}`} style={l.cover_url ? { backgroundImage: `url(${l.cover_url})` } : undefined} />
            <h3>{l.title}</h3>
          </Link>
        ))}
      </div>
    </>
  );
}
