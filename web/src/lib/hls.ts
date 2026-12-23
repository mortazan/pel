// hls.js حدود ۱۸۰ کیلوبایت (فشرده) است؛ فقط وقتی واقعاً پخشی لازم باشد بارگیری می‌شود.
import type Hls from "hls.js";

export type HlsClass = typeof Hls;

let pending: Promise<HlsClass> | null = null;

export function loadHls(): Promise<HlsClass> {
  pending ??= import("hls.js").then((m) => m.default).catch((e) => { pending = null; throw e; });
  return pending;
}

// همان شرط Hls.isSupported، بدون نیاز به بارگیری کتابخانه
export function hlsSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { ManagedMediaSource?: typeof MediaSource; MediaSource?: typeof MediaSource };
  const MS = w.ManagedMediaSource ?? w.MediaSource;
  return !!MS?.isTypeSupported?.('video/mp4; codecs="avc1.42E01E,mp4a.40.2"');
}
