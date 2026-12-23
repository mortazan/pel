import { streamProxy } from "@/lib/stream-proxy";

// آپلود تکه‌تکه و قابل ادامه: POST شروع (گرفتن جایگاه)، PUT هر تکه. به‌صورت جریانی به Go می‌رود.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = streamProxy, PUT = streamProxy;
