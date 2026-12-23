import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

// پروکسی استریمی برای آپلود فایل‌های حجیم به بک‌اند Go.
//
// چرا rewrite کافی نیست: در Next.js 16 بدنه درخواستی که از rewrite (پروکسی داخلی) رد می‌شود
// در حافظه نگه داشته و در ۱۰ مگابایت بریده می‌شود و پروکسی بعد از ۳۰ ثانیه قطع می‌کند؛
// پس هر فایل بزرگ‌تر از ۱۰ مگابایت به Go ناقص می‌رسید، Go منتظر بقیه می‌ماند و آپلود با خطای ۵۰۰ تمام می‌شد.
// اینجا بدنه تکه‌تکه و بدون بافر کامل در RAM مستقیم به Go فرستاده می‌شود و سقف حجم و زمان ندارد.
const API = process.env.API_INTERNAL_URL ?? "http://localhost:8000";
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer", "host", "expect", "accept-encoding"]);

// همان مسیر درخواست را به Go می‌فرستد (مستقیم به‌عنوان GET/POST هندلر route استفاده می‌شود)
export function streamProxy(req: Request): Promise<Response> {
  const src = new URL(req.url);
  return proxyTo(req, src.pathname + src.search);
}

export function proxyTo(req: Request, path: string): Promise<Response> {
  const src = new URL(req.url);
  const target = new URL(path, API);
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => { if (!HOP.has(k)) headers[k] = v; });
  headers["x-forwarded-host"] = req.headers.get("host") ?? src.host;
  headers["x-forwarded-proto"] = src.protocol.replace(":", "");
  const mod = target.protocol === "https:" ? https : http;

  return new Promise((resolve) => {
    let done = false;
    const fail = (status: number, error: string) => { if (!done) { done = true; resolve(Response.json({ error }, { status })); } };
    const up = mod.request(target, { method: req.method, headers, agent: false }, (res) => { // agent:false = اتصال تازه برای هر درخواست؛ اتصال کهنه keep-alive دیگر ۴۰۸/۵۰۰ نمی‌دهد
      const h = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined || HOP.has(k)) continue;
        if (Array.isArray(v)) v.forEach((x) => h.append(k, x)); else h.set(k, String(v));
      }
      const status = res.statusCode ?? 502;
      const body = status === 204 || status === 304 || req.method === "HEAD" ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
      if (!body) res.resume();
      done = true;
      resolve(new Response(body, { status, headers: h }));
    });
    up.setTimeout(0); // آپلود چندگیگابایتی روی اینترنت کند ممکن است ده‌ها دقیقه طول بکشد
    up.on("error", () => fail(502, "ارتباط با سرور برقرار نشد؛ دوباره تلاش کنید."));
    req.signal?.addEventListener("abort", () => up.destroy());
    if (!req.body) { up.end(); return; }
    const body = Readable.fromWeb(req.body as import("node:stream/web").ReadableStream<Uint8Array>);
    body.on("error", (e) => up.destroy(e)); // قطع اتصال کاربر وسط آپلود ← Go فایل نیمه‌کاره را پاک می‌کند
    body.pipe(up);
  });
}
