import type { Metadata } from "next";
import { ReactNode } from "react";

export const metadata: Metadata = { title: "جست‌وجو", robots: { index: false, follow: true } };

export default function SearchLayout({ children }: { children: ReactNode }) { return children; }
