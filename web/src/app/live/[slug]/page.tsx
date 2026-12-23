import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import { Channel } from "@/lib/types";
import LiveView from "./LiveView";

export const revalidate = 0;

export default async function LivePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ch = await apiGet<Channel>(`/channels/${slug}`, 0);
  if (!ch) notFound();
  return <LiveView initial={ch} slug={slug} />;
}
