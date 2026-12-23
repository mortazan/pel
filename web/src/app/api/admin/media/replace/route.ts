import { proxyTo } from "@/lib/stream-proxy";

// جایگزینی فایل اثر: POST /api/admin/media/replace?id=12 ← Go: /api/admin/media/12/replace
// مسیر ثابت است چون در Next.js 16 مسیرهای پویا (‎[id]‎) بعد از rewrite بررسی می‌شوند و آپلود باز به پروکسی ۱۰ مگابایتی می‌رفت.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه اثر نامعتبر است" }, { status: 400 });
  return proxyTo(req, `/api/admin/media/${id}/replace`);
}
