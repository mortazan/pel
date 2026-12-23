import ListPage, { type ListQuery } from "@/components/ListPage";

// همیشه تازه از API (که خودش در Redis کش دارد) تا تغییر چینش فورا دیده شود.
export const dynamic = "force-dynamic";
export const metadata = { title: "سخنرانان", description: "فهرست سخنرانان مذهبی و سخنرانی‌هایشان", alternates: { canonical: "/sokhanranan" } };

export default function Sokhanranan({ searchParams }: { searchParams: ListQuery }) {
  return <ListPage page="sokhanranan" title="سخنرانان" query={searchParams} />;
}
