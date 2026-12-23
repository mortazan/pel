"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { recordVisit } from "@/lib/interests";

export default function InterestTracker() {
  const path = usePathname();
  useEffect(() => { recordVisit(path); }, [path]);
  return null;
}
