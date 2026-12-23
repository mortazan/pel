// شماره صفحه از پارامتر ?p= نشانی (صفحه‌بندی فهرست‌ها)
export const pageOf = (v: unknown) => Math.min(10000, Math.max(1, Math.floor(Number(v)) || 1));
// افزودن page به مسیر API فهرست آثار
export const withPage = (ep: string, p: number) => `${ep}${ep.includes("?") ? "&" : "?"}page=${p}`;
export type Paged<T = any> = { items: T[]; next_cursor: number | null; total?: number; page?: number; pages?: number };
