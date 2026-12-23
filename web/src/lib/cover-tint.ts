"use client";

import { useEffect, useState } from "react";

// رنگ غالب کاور برای شیشه نوار پخش. تصویر در یک canvas کوچک کشیده می‌شود و میانگین وزن‌دار
// (رنگ‌های اشباع‌تر وزن بیشتر) گرفته می‌شود؛ سپس روشنایی محدود می‌شود تا متن سفید روی آن خوانا بماند.
// اگر تصویر اجازه خواندن پیکسل ندهد (CORS) یا کاوری نباشد، رنگ طلایی پیش‌فرض تم برمی‌گردد.
export const DEFAULT_TINT = "176,128,52";
const cache = new Map<string, string>();

function pick(img: HTMLImageElement): string | null {
  const N = 24;
  const c = document.createElement("canvas");
  c.width = N; c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, N, N);
  let d: Uint8ClampedArray;
  try { d = g.getImageData(0, 0, N, N).data; } catch { return null; }
  let r = 0, gg = 0, b = 0, w = 0;
  for (let i = 0; i < d.length; i += 4) {
    const R = d[i], G = d[i + 1], B = d[i + 2];
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    const sat = mx ? (mx - mn) / mx : 0, lum = mx / 255;
    // پیکسل‌های خیلی تیره یا خیلی روشن رنگ واقعی کاور را نشان نمی‌دهند
    const k = 0.15 + sat * sat * 2.5 * (lum > 0.12 && lum < 0.96 ? 1 : 0.2);
    r += R * k; gg += G * k; b += B * k; w += k;
  }
  if (!w) return null;
  r /= w; gg /= w; b /= w;
  // روشنایی نسبی را بین ۰٫۱۸ و ۰٫۴۲ نگه می‌داریم
  const L = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
  const target = Math.min(0.42, Math.max(0.18, L));
  const f = L ? target / L : 1;
  const cl = (v: number) => Math.round(Math.max(0, Math.min(255, v * f)));
  return `${cl(r)},${cl(gg)},${cl(b)}`;
}

export function useCoverTint(url?: string | null): string {
  const [tint, setTint] = useState(() => (url && cache.get(url)) || DEFAULT_TINT);
  useEffect(() => {
    if (!url) { setTint(DEFAULT_TINT); return; }
    const hit = cache.get(url);
    if (hit) { setTint(hit); return; }
    let live = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      const v = pick(img) ?? DEFAULT_TINT;
      if (cache.size > 60) cache.delete(cache.keys().next().value as string);
      cache.set(url, v);
      if (live) setTint(v);
    };
    img.onerror = () => { if (live) setTint(DEFAULT_TINT); };
    img.src = url;
    return () => { live = false; };
  }, [url]);
  return tint;
}
