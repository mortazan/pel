// آدرس صفحه‌ها همان آدرس‌های سایت قبلی است
export const artistPath = (slug: string, role?: string) => `/${role === "sokhanran" ? "sokhanranan" : "madahan"}/${encodeURIComponent(slug)}`;
export const categoryPath = (slug: string, kind?: string) => `/${kind === "style" ? "styles" : kind === "occasion" ? "events" : "categories"}/${encodeURIComponent(slug)}`;

// پارامتر مسیر ممکن است کدگذاری‌شده برسد
export const decodeSlug = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
