import ListPage, { type ListQuery } from "@/components/ListPage";

// همیشه تازه از API (که خودش در Redis کش دارد) تا تغییر چینش فورا دیده شود.
export const dynamic = "force-dynamic";
export const metadata = { title: "سبک‌ها", description: "آثار بر اساس سبک: روضه، مدح، مولودی، شور و…", alternates: { canonical: "/styles" } };

export default function Styles({ searchParams }: { searchParams: ListQuery }) {
  return <ListPage page="styles" title="سبک‌ها" query={searchParams} />;
}
