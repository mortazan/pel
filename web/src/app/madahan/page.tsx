import ListPage, { type ListQuery } from "@/components/ListPage";

// همیشه تازه از API (که خودش در Redis کش دارد) تا تغییر چینش فورا دیده شود.
export const dynamic = "force-dynamic";
export const metadata = { title: "مداحان", description: "فهرست مداحان اهل‌بیت و آثارشان", alternates: { canonical: "/madahan" } };

export default function Madahan({ searchParams }: { searchParams: ListQuery }) {
  return <ListPage page="madahan" title="مداحان" query={searchParams} />;
}
