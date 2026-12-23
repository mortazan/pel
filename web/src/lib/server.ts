// فراخوانی از سمت سرور Next.js (ISR). آدرس داخلی شبکه Docker را ترجیح می‌دهد.
const BASE = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function apiGet<T>(path: string, revalidate = 60): Promise<T | null> {
  try {
    const r = await fetch(`${BASE}/api${path}`, { next: { revalidate } });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
export const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
