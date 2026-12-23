import { streamProxy } from "@/lib/stream-proxy";

// آپلود فایل از این مسیر استریمی به Go می‌رود (نه rewrite که بدنه را در ۱۰ مگابایت می‌بُرد). توضیح در lib/stream-proxy.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = streamProxy, POST = streamProxy, PUT = streamProxy, DELETE = streamProxy;
