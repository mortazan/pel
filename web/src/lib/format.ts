export const fa = (n: number) => n.toLocaleString("fa-IR");

export function fmtDur(sec = 0) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0"), rr = String(r).padStart(2, "0");
  return (h ? `${h}:${mm}:${rr}` : `${mm}:${rr}`).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}

export function fmtViews(n = 0) {
  if (n >= 1_000_000) return `${fa(Math.round(n / 100_000) / 10)} میلیون`;
  if (n >= 1000) return `${fa(Math.round(n / 100) / 10)} هزار`;
  return fa(n);
}
