import ListPage, { type ListQuery } from "@/components/ListPage";

// همیشه تازه از API (که خودش در Redis کش دارد) تا تغییر چینش فورا دیده شود.
export const dynamic = "force-dynamic";
export const metadata = { title: "مناسبت‌ها", description: "آثار مذهبی بر اساس مناسبت‌های قمری", alternates: { canonical: "/events" } };

export default function Events({ searchParams }: { searchParams: ListQuery }) {
  return <ListPage page="events" title="مناسبت‌ها" query={searchParams} />;
}
