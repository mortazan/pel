import type { Metadata } from "next";
import ReelsFeed from "@/components/reels/ReelsFeed";

export const metadata: Metadata = { title: "ریلز", description: "ویدئوهای کوتاه مداحی و نماهنگ؛ بکشید و ببینید.", alternates: { canonical: "/reels" } };

export default function ReelsPage() {
  return <ReelsFeed />;
}
