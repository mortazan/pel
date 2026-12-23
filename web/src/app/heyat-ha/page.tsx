import ListPage, { type ListQuery } from "@/components/ListPage";

// همیشه تازه از API (که خودش در Redis کش دارد) تا تغییر چینش فورا دیده شود.
export const dynamic = "force-dynamic";
export const metadata = { title: "هیئت‌ها", description: "هیئت‌های مذهبی و آثار ضبط‌شده در مراسم آن‌ها", alternates: { canonical: "/heyat-ha" } };

export default function Hayats({ searchParams }: { searchParams: ListQuery }) {
  return <ListPage page="heyat-ha" title="هیئت‌ها" query={searchParams} />;
}
