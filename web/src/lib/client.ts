// نشست با کوکی httpOnly نگه داشته می‌شود؛ جاوااسکریپت به توکن دسترسی ندارد.
// همه درخواست‌ها به مسیر هم‌مبدأ /api می‌روند (rewrite در توسعه، reverse proxy در تولید).
const H = { "X-Requested-With": "plan3" };

let authed = false;
let role = "";
export const isAuthed = () => authed;
export const isAdmin = () => authed && role === "admin";

function emit() {
  window.dispatchEvent(new Event("p3-auth"));
}

export async function refreshSession(): Promise<boolean> {
  try {
    const r = await fetch("/api/auth/session", { headers: H, cache: "no-store" });
    const d = r.ok ? await r.json() : null;
    authed = !!d?.authenticated;
    role = d?.role ?? "";
  } catch {
    authed = false;
    role = "";
  }
  emit();
  return authed;
}

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST", headers: H }).catch(() => {});
  authed = false;
  role = "";
  emit();
}

export async function clientFetch<T = any>(path: string, init: RequestInit = {}): Promise<T | null> {
  const headers = new Headers(init.headers);
  headers.set("X-Requested-With", "plan3");
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  try {
    const r = await fetch(`/api${path}`, { ...init, headers, credentials: "same-origin" });
    if (r.status === 401 && authed) {
      authed = false;
      emit();
    }
    if (!r.ok) return null;
    if (r.status === 202 || r.status === 204) return {} as T;
    const txt = await r.text();
    return txt ? (JSON.parse(txt) as T) : ({} as T);
  } catch {
    return null;
  }
}

export const post = (path: string, body?: unknown) =>
  clientFetch(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export async function apiPost<T = any>(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const r = await fetch(`/api${path}`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin",
    });
    let data: T | null = null;
    try { data = (await r.json()) as T; } catch {}
    return { ok: r.ok, status: r.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}
