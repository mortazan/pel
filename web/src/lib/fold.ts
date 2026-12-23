// یکسان‌سازی نویسه‌های فارسی/عربی برای جست‌وجوی سمت مرورگر
export const foldFa = (s: string) =>
  s.toLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه")
    .replace(/[\u064B-\u065F\u0640]/g, "").replace(/\u200c/g, " ")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/\s+/g, " ").trim();
