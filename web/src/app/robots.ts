import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
    return { rules: { userAgent: "*", allow: "/", disallow: ["/library", "/notifications", "/login", "/admin", "/search", "/payment", "/offline", "/api/admin"] }, sitemap: [`${site}/api/sitemap.xml`], host: site };
}
