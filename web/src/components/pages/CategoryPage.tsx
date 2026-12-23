import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { categoryPath, decodeSlug } from "@/lib/paths";
import { apiGet } from "@/lib/server";
import YearArchive from "@/components/YearArchive";
import FollowButton, { FollowType } from "@/components/FollowButton";
import { pageOf, withPage, type Paged } from "@/lib/page";

export type CategoryProps = { params: Promise<{ slug: string }>; searchParams?: Promise<{ p?: string }> };

export default async function CategoryPage({ params, searchParams, kind }: CategoryProps & { kind?: "style" | "occasion" }) {
  const slug = decodeSlug((await params).slug);
  const page = pageOf((await searchParams)?.p);
  const [cats, media] = await Promise.all([
    apiGet<{ id: number; slug: string; name: string; kind: string; parent_id: number }[]>("/categories", 600),
    apiGet<Paged>(withPage(`/media?category=${encodeURIComponent(slug)}`, page)),
  ]);
  const c = cats?.find((x) => x.slug === slug);
  if (!c) notFound();
  // هر دسته فقط زیر آدرس نوع خودش نمایش داده می‌شود
  const path = categoryPath(c.slug, c.kind);
  if ((c.kind === "style" || c.kind === "occasion" ? c.kind : undefined) !== kind) redirect(path);
  const followable = ["topic", "style", "occasion"].includes(c.kind);
  return (
    <>
      {followable && <div className="row-btns" style={{ marginBottom: 12 }}><FollowButton type={c.kind as FollowType} id={Number(c.id)} next={path} /></div>}
      {cats!.some((x) => x.parent_id === c.id) && (
        <div className="chips">{cats!.filter((x) => x.parent_id === c.id).map((x) => <Link key={x.id} className="chip" href={categoryPath(x.slug, x.kind)}>{x.name}</Link>)}</div>
      )}
      <YearArchive key={slug} title={c.name} items={media?.items ?? []} next={media?.next_cursor ?? null} endpoint={`/media?category=${encodeURIComponent(slug)}`} playAll page={page} total={media?.total} />
      {!media?.items?.length && page === 1 && <><h1>{c.name}</h1><p className="muted">هنوز اثری در این دسته نیست.</p></>}
    </>
  );
}
