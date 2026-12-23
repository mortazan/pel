// تبدیل تاریخ با Intl (بدون کتابخانه). همه تاریخ‌ها ظهر UTC هستند تا منطقه زمانی کاربر اثری نگذارد.
export const FA_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export const HIJRI_MONTHS = ["محرم", "صفر", "ربیع‌الاول", "ربیع‌الثانی", "جمادی‌الاول", "جمادی‌الثانی", "رجب", "شعبان", "رمضان", "شوال", "ذی‌القعده", "ذی‌الحجه"];
export const WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];

type Cal = "persian" | "islamic-umalqura" | "gregory";
export type YMD = { y: number; m: number; d: number };

export function parts(date: Date, cal: Cal): YMD {
  const f = new Intl.DateTimeFormat(`en-US-u-ca-${cal}-nu-latn`, { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(date)) if (p.type === "year" || p.type === "month" || p.type === "day") o[p.type] = parseInt(p.value, 10);
  return { y: o.year, m: o.month, d: o.day };
}

const DAY = 86400000;
export const noonUTC = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d, 12));
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
// ستون در هفته‌ای که از شنبه شروع می‌شود (۰ = شنبه)
export const col = (d: Date) => (d.getUTCDay() + 1) % 7;

export function todayLocal(): Date {
  const n = new Date();
  return noonUTC(n.getFullYear(), n.getMonth(), n.getDate());
}

export function firstOfPersianMonth(py: number, pm: number): Date {
  let d = noonUTC(py + 621, 2, 20 + Math.floor((pm - 1) * 30.4));
  for (let i = 0; i < 80; i++) {
    const p = parts(d, "persian");
    if (p.y === py && p.m === pm && p.d === 1) return d;
    const cur = p.y * 12 + p.m, want = py * 12 + pm;
    d = addDays(d, cur > want || (cur === want && p.d > 1) ? -1 : 1);
  }
  return d;
}

export function monthDays(py: number, pm: number): Date[] {
  const first = firstOfPersianMonth(py, pm);
  const out: Date[] = [];
  for (let d = first; parts(d, "persian").m === pm; d = addDays(d, 1)) out.push(d);
  return out;
}

export const nextMonth = (py: number, pm: number): [number, number] => (pm === 12 ? [py + 1, 1] : [py, pm + 1]);
export const prevMonth = (py: number, pm: number): [number, number] => (pm === 1 ? [py - 1, 12] : [py, pm - 1]);
export const faNum = (n: number) => n.toLocaleString("fa-IR", { useGrouping: false });

export const shamsiToDate = (y: number, m: number, d: number): Date | null => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = addDays(firstOfPersianMonth(y, m), d - 1);
  const p = parts(date, "persian");
  return p.m === m && p.y === y ? date : null;
};

// تبدیل تاریخ قمری (ام‌القری) به میلادی با جست‌وجوی روزبه‌روز اطراف تخمین اولیه
export function hijriToDate(hy: number, hm: number, hd: number): Date | null {
  if (hm < 1 || hm > 12 || hd < 1 || hd > 30) return null;
  const want = (hy * 12 + hm) * 31 + hd;
  const epoch = Date.UTC(622, 6, 19, 12);
  let d = new Date(epoch + ((hy - 1) * 354.367 + (hm - 1) * 29.53 + (hd - 1)) * DAY);
  for (let i = 0; i < 60; i++) {
    const p = parts(d, "islamic-umalqura");
    const cur = (p.y * 12 + p.m) * 31 + p.d;
    if (cur === want) return d;
    const diff = Math.round(((p.y * 12 + p.m) - (hy * 12 + hm)) * -29.53 + (hd - p.d));
    d = addDays(d, diff === 0 ? (cur < want ? 1 : -1) : Math.max(-40, Math.min(40, diff)));
  }
  return null;
}

export const shamsiLabel = (d: Date) => { const p = parts(d, "persian"); return `${faNum(p.d)} ${FA_MONTHS[p.m - 1]}`; };
export const hijriLabel = (d: Date) => { const p = parts(d, "islamic-umalqura"); return `${faNum(p.d)} ${HIJRI_MONTHS[p.m - 1]}`; };
