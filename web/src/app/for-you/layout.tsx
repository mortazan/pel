import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "پیشنهاد برای شما",
  description: "پیشنهادهای شخصی از مداحان، هیئت‌ها، شاعران و موضوع‌های موردعلاقه شما.",
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
