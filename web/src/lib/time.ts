// ?t=90 یا ?t=1m30s یا ?t=01:02:03 ← ثانیه
export function parseT(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+(\.\d+)?$/.test(raw)) return Math.floor(+raw);
  const hms = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (hms && (hms[1] || hms[2] || hms[3])) return +(hms[1] ?? 0) * 3600 + +(hms[2] ?? 0) * 60 + +(hms[3] ?? 0);
  const c = raw.split(":").map(Number);
  if (c.length >= 2 && c.length <= 3 && c.every((x) => Number.isFinite(x))) return c.reduce((a, x) => a * 60 + x, 0);
  return 0;
}
