import type { NextConfig } from "next";

// مقدار هنگام build ثابت می‌شود (در Docker از آرگومان build می‌آید).
const API = process.env.API_INTERNAL_URL ?? "http://localhost:8000";

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // کوکی نشست فقط وقتی httpOnly و هم‌مبدأ می‌ماند که مرورگر با همین دامنه صحبت کند.
  // در تولید بهتر است reverse proxy (Caddy/Nginx) مسیر /api را مستقیم به Go بدهد (فایل Caddyfile).
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] }];
  },
  // آدرس‌های سایت قبلی (pelan3.com) با کد ۳۰۱ به صفحه‌های جدید می‌روند تا لینک‌ها و رتبه گوگل از بین نروند.
  async redirects() {
    return [
      ["/madah/:slug", "/madahan/:slug"], ["/sokhanran/:slug", "/sokhanranan/:slug"], ["/style/:slug", "/styles/:slug"],
      ["/types/:slug", "/heyat-ha/:slug"], ["/hayats/:slug", "/heyat-ha/:slug"], ["/artists", "/madahan"], ["/hayats", "/heyat-ha"],
    ].map(([source, destination]) => ({ source, destination, statusCode: 301 as const }));
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${API}/api/:path*` },
      { source: "/media/:path*", destination: `${API}/media/:path*` },
    ];
  },
};
export default config;
