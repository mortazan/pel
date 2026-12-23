import http from "node:http";

// ذخیره متن شعر: PUT /api/admin/media/lyrics?id=12 ← Go: /api/admin/media/12/lyrics
// بدنه کوچک است؛ پس کامل خوانده می‌شود و اگر اتصال به Go قطع شد (ECONNRESET، socket hang up و مانند آن)
// تا سه بار با اتصال تازه دوباره فرستاده می‌شود. علت خطا در لاگ web (docker compose logs web) و در پیام پاسخ می‌آید.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const API = process.env.API_INTERNAL_URL ?? "http://localhost:8000";

function once(path: string, headers: Record<string, string>, body: Buffer): Promise<{ status: number; type: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const u = new URL(path, API);
    const rq = http.request(u, { method: "PUT", headers: { ...headers, "content-length": String(body.length) }, agent: false, timeout: 20000 }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 502, type: String(res.headers["content-type"] ?? "application/json"), body: Buffer.concat(parts) }));
      res.on("error", reject);
    });
    rq.on("timeout", () => rq.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    rq.on("error", reject);
    rq.end(body);
  });
}

export async function PUT(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه اثر نامعتبر است" }, { status: 400 });
  const body = Buffer.from(await req.arrayBuffer());
  const headers: Record<string, string> = { "content-type": "application/json", "x-requested-with": req.headers.get("x-requested-with") ?? "" };
  const cookie = req.headers.get("cookie"); if (cookie) headers.cookie = cookie;
  const auth = req.headers.get("authorization"); if (auth) headers.authorization = auth;
  let last = "";
  for (let i = 0; i < 3; i++) {
    try {
      const r = await once(`/api/admin/media/${id}/lyrics`, headers, body);
      return new Response(new Uint8Array(r.body), { status: r.status, headers: { "content-type": r.type } });
    } catch (e: any) {
      last = `${e?.code ?? e?.name ?? "error"}: ${e?.message ?? ""}`;
      console.error(`[lyrics-save] attempt ${i + 1} failed for media ${id} -> ${API}: ${last}`);
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  return Response.json({ error: `ارتباط وب با سرویس api برقرار نشد (${last})` }, { status: 502 });
}
