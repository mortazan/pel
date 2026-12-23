"use client";

import { useEffect } from "react";
import { refreshSession } from "@/lib/client";

// وضعیت ورود را هنگام بارگذاری از سرور می‌پرسد (کوکی httpOnly از جاوااسکریپت خوانده نمی‌شود).
export default function AuthInit() {
  useEffect(() => { refreshSession(); }, []);
  return null;
}
