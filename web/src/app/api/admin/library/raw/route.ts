import { proxyTo } from "@/lib/stream-proxy";

// دانلود/پخش فایل کتابخانه: GET /api/admin/library/raw?id=12[&inline=1]
// مسیر ثابت است تا فایل حجیم به‌صورت جریانی (با پشتیبانی Range) و بدون محدودیت زمان rewrite برسد.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه فایل نامعتبر است" }, { status: 400 });
  return proxyTo(req, `/api/admin/library/files/${id}/raw${q.get("inline") === "1" ? "?inline=1" : ""}`);
}
