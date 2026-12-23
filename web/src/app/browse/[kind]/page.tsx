import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { apiGet } from "@/lib/server";
import YearArchive from "@/components/YearArchive";
import { pageOf, withPage, type Paged } from "@/lib/page";

export const revalidate = 60;

export default async function Browse({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<{ p?: string }> }) {
  const { kind } = await params;
  const page = pageOf((await searchParams).p);
  if (kind !== "audio" && kind !== "video") notFound();
  const endpoint = `/media?kind=${kind}`;
  const data = await apiGet<Paged>(withPage(endpoint, page));
  return (
    <>
      <YearArchive key={kind} lead={<Link className="btn adv-btn" href={`/search?kind=${kind}`}><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M4 6h16M7 12h10M10 18h4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>جست‌وجو و فیلتر پیشرفته</Link>} title={kind === "audio" ? "صوت‌ها" : "ویدئوها"} items={data?.items ?? []} next={data?.next_cursor ?? null} endpoint={endpoint} playAll page={page} total={data?.total} />
      {!data?.items?.length && page === 1 && <p className="muted">هنوز اثری منتشر نشده است.</p>}
    </>
  );
}
