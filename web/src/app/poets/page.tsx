import ListPage, { type ListQuery } from "@/components/ListPage";

// همیشه تازه از API (که خودش در Redis کش دارد) تا تغییر چینش فورا دیده شود.
export const dynamic = "force-dynamic";
export const metadata = { title: "شاعران", description: "فهرست شاعران آیینی و آثار منتشرشده با اشعار آن‌ها", alternates: { canonical: "/poets" } };

export default function Poets({ searchParams }: { searchParams: ListQuery }) {
  return <ListPage page="poets" title="شاعران" query={searchParams} />;
}
