import { proxyTo } from "@/lib/stream-proxy";

// فایل‌های تکمیلی اثر (صوت، ویدئو، ریلز): POST /api/admin/media/files?id=12&role=audio&variant=original
// مسیر ثابت است تا آپلود حجیم به‌صورت جریانی و بدون سقف ۱۰ مگابایتی به Go برسد.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه اثر نامعتبر است" }, { status: 400 });
  const p = new URLSearchParams({ role: q.get("role") ?? "", variant: q.get("variant") ?? "" });
  return proxyTo(req, `/api/admin/media/${id}/files?${p}`);
}
export function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه اثر نامعتبر است" }, { status: 400 });
  return proxyTo(req, `/api/admin/media/${id}/files`);
}
