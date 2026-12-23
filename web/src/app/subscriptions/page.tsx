import type { Metadata } from "next";
import SubscriptionsFeed from "@/components/SubscriptionsFeed";

export const metadata: Metadata = { title: "اشتراک‌ها", robots: { index: false } };

export default function SubscriptionsPage() {
  return (
    <>
      <header className="page-h"><h1>اشتراک‌ها</h1><p className="muted">تازه‌ترین آثار کسانی که دنبال می‌کنید</p></header>
      <SubscriptionsFeed />
    </>
  );
}
