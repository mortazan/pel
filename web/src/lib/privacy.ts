"use client";

import { clientFetch } from "@/lib/client";

// وضعیت «یادگیری پیشنهادها از رفتار من»؛ پیش‌فرض روشن. ثبت تماشای ریلز فقط وقتی روشن است ارسال می‌شود.
let learn = true;
export const learnOn = () => learn;
export const setLearnLocal = (v: boolean) => { learn = v; };

export async function loadPrivacy(): Promise<void> {
  const d = await clientFetch<{ learn_activity: boolean }>("/me/privacy");
  if (d) learn = d.learn_activity !== false;
}
