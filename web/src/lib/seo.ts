// JSON-LD را برای درج در <script> امن می‌کند (جلوگیری از بسته شدن تگ با </script>).
export const safeJson = (obj: unknown) => JSON.stringify(obj).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "");

// فقط نشانی‌های http/https به‌عنوان لینک خارجی نمایش داده می‌شوند.
export const safeUrl = (u: unknown): string | null => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);
