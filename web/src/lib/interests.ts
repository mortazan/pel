// علاقه‌های بازدیدکننده در همین مرورگر: تعداد بازدید مداح، سخنران، شاعر، هیئت، سبک، مناسبت، برچسب و اثر.
const KEY = "p3-seen";
const MAX = 60;
type Seen = Record<string, [number, number]>; // کلید → [تعداد، زمان آخرین بازدید]

const TYPES: Record<string, string> = { m: "m", madahan: "a", sokhanranan: "a", poets: "p", "heyat-ha": "h", styles: "c", events: "c", categories: "c", tags: "t" };

function read(): Seen {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; }
}

export function keyOfPath(path: string): string | null {
  const [, head, slug, rest] = path.split("/");
  const t = TYPES[head];
  if (!t || !slug || rest) return null;
  try { return `${t}:${decodeURIComponent(slug)}`; } catch { return null; }
}

export function recordVisit(path: string) {
  const k = keyOfPath(path);
  if (!k) return;
  const s = read();
  s[k] = [Math.min((s[k]?.[0] ?? 0) + 1, 10), Date.now()];
  const keep = Object.entries(s).sort((a, b) => b[1][1] - a[1][1]).slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep))); } catch {}
}

export const seenCounts = (): Record<string, number> => Object.fromEntries(Object.entries(read()).map(([k, v]) => [k, v[0]]));
export const seenOfHref = (href: string) => read()[keyOfPath(href) ?? ""]?.[0] ?? 0;
export const clearSeen = () => { try { localStorage.removeItem(KEY); } catch {} };
