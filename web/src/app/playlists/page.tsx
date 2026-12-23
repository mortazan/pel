import type { Metadata } from "next";
import { apiGet } from "@/lib/server";
import ListsIndex from "@/components/ListsIndex";
import type { PlList } from "@/components/ListCard";

export const revalidate = 30;
export const metadata: Metadata = { title: "لیست‌های پخش", alternates: { canonical: "/playlists" } };

export default async function ListsPage() {
  const lists = await apiGet<PlList[]>("/lists", 30);
  return <ListsIndex lists={lists ?? []} />;
}
