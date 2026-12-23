import Link from "@/components/Link";
import { apiGet } from "@/lib/server";
import YearArchive from "@/components/YearArchive";
import { pageOf, withPage, type Paged } from "@/lib/page";

export const revalidate = 60;
export const metadata = { title: "سخنرانی‌ها", description: "همه سخنرانی‌ها به تفکیک موضوع", alternates: { canonical: "/speeches" } };

export default async function Speeches({ searchParams }: { searchParams: Promise<{ topic?: string; p?: string }> }) {
  const { topic, p } = await searchParams;
  const page = pageOf(p);
  const q = `${topic ? `&category=${encodeURIComponent(topic)}` : ""}`;
  const [data, cats] = await Promise.all([
    apiGet<Paged>(withPage(`/media?speech=1${q}`, page)),
    apiGet<{ slug: string; name: string; kind: string }[]>(`/categories`, 60),
  ]);
  const topics = (cats ?? []).filter((c) => c.kind === "speech_topic");
  const items = data?.items ?? [];
  return (
    <>
      {topics.length > 0 && (
        <nav className="chips" aria-label="موضوع سخنرانی">
          <Link className={`chip ${!topic ? "on" : ""}`} href="/speeches">همه موضوع‌ها</Link>
          {topics.map((t) => <Link key={t.slug} className={`chip ${topic === t.slug ? "on" : ""}`} href={`/speeches?topic=${encodeURIComponent(t.slug)}`}>{t.name}</Link>)}
        </nav>
      )}
      <p><Link className="btn" href="/sokhanranan">سخنرانان</Link></p>
      <YearArchive key={q} title="سخنرانی‌ها" items={items} next={data?.next_cursor ?? null} endpoint={`/media?speech=1${q}`} playAll page={page} total={data?.total} />
      {items.length === 0 && page === 1 && <><h1>سخنرانی‌ها</h1><p className="muted">هنوز سخنرانی‌ای منتشر نشده است.</p></>}
    </>
  );
}
