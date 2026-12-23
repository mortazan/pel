import { clientFetch } from "./client";

export type PushState = "unsupported" | "ios-install" | "denied" | "off" | "on";

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const isIOS = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () =>
  typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  // بافر صریح ArrayBuffer (نه SharedArrayBuffer) تا با نوع BufferSource در TypeScript جدید سازگار باشد
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  // اولویت با Service Worker ثبت‌شده؛ در حالت توسعه ثبت نمی‌شود و اعلان در دسترس نیست
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg) return reg;
  return Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((r) => setTimeout(() => r(undefined), 4000))]);
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

// وضعیت این دستگاه برای کاربر فعلی
export async function pushState(): Promise<{ state: PushState; endpoint?: string }> {
  if (!pushSupported()) return { state: isIOS() && !standalone() ? "ios-install" : "unsupported" };
  if (Notification.permission === "denied") return { state: "denied" };
  const sub = await currentSubscription();
  if (!sub) return { state: "off" };
  const st = await clientFetch<{ registered: boolean }>("/me/push/status", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
  return { state: st?.registered ? "on" : "off", endpoint: sub.endpoint };
}

// باید از رویداد کلیک کاربر فراخوانی شود (مرورگر اجازه درخواست مجوز را فقط با کنش کاربر می‌دهد)
export async function enablePush(): Promise<{ ok: boolean; error?: string }> {
  if (!pushSupported()) return { ok: false, error: "این مرورگر از اعلان وب پشتیبانی نمی‌کند." };
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") return { ok: false, error: "اجازه نمایش اعلان داده نشد." };
  const reg = await registration();
  if (!reg) return { ok: false, error: "سرویس اعلان آماده نیست (در حالت توسعه فعال نمی‌شود)." };
  const k = await clientFetch<{ public_key: string }>("/push/key");
  if (!k?.public_key) return { ok: false, error: "سرویس اعلان روی سرور آماده نیست." };
  let sub = await reg.pushManager.getSubscription();
  try {
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(k.public_key) });
  } catch {
    return { ok: false, error: "ساخت اشتراک اعلان ناموفق بود (ممکن است سرویس اعلان مرورگر در دسترس نباشد)." };
  }
  const j = sub.toJSON();
  const r = await clientFetch("/me/push/subscribe", { method: "POST", body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys }) });
  return r ? { ok: true } : { ok: false, error: "ثبت اشتراک در سرور ناموفق بود." };
}

// حذف دستگاه از حساب (اشتراک مرورگر را هم لغو می‌کند)
export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await clientFetch("/me/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
  await sub.unsubscribe().catch(() => {});
}

// هنگام خروج از حساب: فقط پیوند دستگاه با حساب را بردار تا کاربر بعدی اعلان‌های این حساب را نبیند
export async function detachPush() {
  try {
    const sub = await currentSubscription();
    if (sub) await clientFetch("/me/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
  } catch {}
}
