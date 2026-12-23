// پخش خودکار با سیاست‌های مرورگر سازگار: ابتدا با صدا، اگر ممنوع بود بی‌صدا، و اگر آن هم ممنوع بود «blocked».
export type PlayResult = "playing" | "muted" | "blocked" | "aborted";

const nameOf = (e: unknown) => (e as { name?: string } | null)?.name ?? "";

export async function tryPlay(v: HTMLMediaElement): Promise<PlayResult> {
  try {
    await v.play();
    return "playing";
  } catch (e) {
    const n = nameOf(e);
    // پخش با pause یا تغییر منبع قطع شد؛ خطای واقعی نیست
    if (n === "AbortError") return "aborted";
    if (n === "NotAllowedError" && !v.muted) {
      v.muted = true;
      try { await v.play(); return "muted"; }
      catch (e2) { return nameOf(e2) === "AbortError" ? "aborted" : "blocked"; }
    }
    return n === "NotAllowedError" ? "blocked" : "aborted";
  }
}
