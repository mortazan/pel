import { clientFetch } from "./client";

export const aGet = <T = any>(path: string) => clientFetch<T>(`/admin${path}`);
export const aPost = <T = any>(path: string, body?: unknown) =>
  clientFetch<T>(`/admin${path}`, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const aPut = <T = any>(path: string, body: unknown) => clientFetch<T>(`/admin${path}`, { method: "PUT", body: JSON.stringify(body) });
export const aDel = <T = any>(path: string) => clientFetch<T>(`/admin${path}`, { method: "DELETE" });

export const when = (s?: string) => (s ? new Date(s).toLocaleString("fa-IR") : "");

type UpRes = { status: number; data: any };

// یک درخواست XHR با نوار پیشرفت؛ اگر idle میلی‌ثانیه هیچ پیشرفتی نباشد «گیرکرده» حساب و قطع می‌شود
function send(method: string, url: string, body: XMLHttpRequestBodyInit | Blob, headers: Record<string, string>, onSent?: (bytes: number, total: number) => void, idle = 0, signal?: AbortSignal): Promise<UpRes> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    if (signal?.aborted) { resolve({ status: -1, data: null }); return; }
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { if (!idle) return; clearTimeout(timer); timer = setTimeout(() => xhr.abort(), idle); };
    xhr.open(method, url);
    xhr.setRequestHeader("X-Requested-With", "plan3");
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => { alive(); if (e.lengthComputable) onSent?.(e.loaded, e.total); };
    xhr.onload = () => {
      let data: any = null;
      try { data = JSON.parse(xhr.responseText); } catch {}
      resolve({ status: xhr.status, data });
    };
    xhr.onerror = xhr.onabort = () => resolve({ status: signal?.aborted ? -1 : 0, data: null });
    xhr.onloadend = () => clearTimeout(timer);
    alive();
    xhr.send(body);
  });
}

// پیام کوچک پایین صفحه درباره وضعیت اتصال هنگام آپلود
function noteEl(key: string, text: string) {
  const id = `up-note-${key}`;
  let el = document.getElementById(id);
  if (!text) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = id;
    el.className = "up-note";
    el.setAttribute("role", "status");
    let box = document.getElementById("up-notes");
    if (!box) { box = document.createElement("div"); box.id = "up-notes"; document.body.appendChild(box); }
    box.appendChild(el);
  }
  el.textContent = text;
}

// صبر پیش از تلاش دوباره؛ اگر اینترنت قطع است تا وصل شدن (حداکثر دو دقیقه) منتظر می‌ماند
const pause = (ms: number) => new Promise<void>((done) => {
  if (navigator.onLine) { setTimeout(done, ms); return; }
  const go = () => { clearTimeout(t); window.removeEventListener("online", go); done(); };
  const t = setTimeout(go, 120_000);
  window.addEventListener("online", go);
});

const MIN_CHUNK = 128 * 1024, MAX_CHUNK = 8 * 1024 * 1024, STALL = 30_000, TRIES = 30;

// آپلود تکه‌تکه و قابل ادامه برای فایل‌های صوت و ویدئو
export type UpOpts = { purpose?: string; signal?: AbortSignal; quiet?: boolean };

async function chunked(path: string, form: FormData, file: File, onProgress: (pct: number) => void, opts: UpOpts = {}): Promise<UpRes> {
  const { signal } = opts;
  const key = `${path}|${file.name}|${file.size}|${file.lastModified}`;
  const noteKey = String(Math.random()).slice(2);
  const note = (k: string, t: string) => { if (!opts.quiet) noteEl(k, t); };
  const start = () => send("POST", "/api/admin/uploads", JSON.stringify({ name: file.name, size: file.size, key, purpose: opts.purpose }), { "Content-Type": "application/json" }, undefined, STALL, signal);
  let shown = 0;
  const show = (bytes: number) => { const p = Math.min(99, Math.floor((bytes / file.size) * 100)); if (p > shown) { shown = p; onProgress(p); } };

  let id = "", offset = 0, size = 512 * 1024, fails = 0, best = 0;
  try {
    while (!id || offset < file.size) {
      if (signal?.aborted) return { status: -1, data: null };
      let res: UpRes;
      if (!id) {
        res = await start();
        if (res.status === 200 && res.data?.id) {
          id = res.data.id; offset = res.data.offset;
          if (offset > 0) { show(offset); note(noteKey, `«${file.name}»: ادامه آپلود از ${shown.toLocaleString("fa-IR")}٪`); }
          best = Math.max(best, offset);
          continue;
        }
      } else {
        const piece = file.slice(offset, offset + size);
        const t0 = Date.now();
        res = await send("PUT", `/api/admin/uploads?id=${id}&offset=${offset}`, piece, { "Content-Type": "application/octet-stream" }, (n) => show(offset + n), STALL, signal);
        if (res.status === 200 && typeof res.data?.offset === "number") {
          offset = res.data.offset;
          if (offset > best) { best = offset; fails = 0; }
          show(offset);
          note(noteKey, "");
          // اندازه تکه با سرعت اتصال تنظیم می‌شود تا هر تکه چند ثانیه طول بکشد
          const took = Date.now() - t0;
          if (took < 4000) size = Math.min(MAX_CHUNK, size * 2);
          else if (took > 12000) size = Math.max(MIN_CHUNK, size / 2);
          continue;
        }
      }
      if (signal?.aborted) return { status: -1, data: null };
      // خطاهای قطعی تکرار نمی‌شوند
      if ([400, 401, 403, 404, 413, 507].includes(res.status)) return res;
      if (++fails > TRIES) return { status: 0, data: null };
      note(noteKey, `«${file.name}»: اتصال قطع شد یا گیر کرد؛ تلاش دوباره (${fails.toLocaleString("fa-IR")})… آنچه آپلود شده حفظ می‌شود.`);
      size = Math.max(MIN_CHUNK, size / 2);
      await pause(Math.min(15_000, 1000 * fails));
      id = ""; // جایگاه دقیق دوباره از سرور پرسیده می‌شود
    }

    onProgress(99);
    note(noteKey, "");
    const rest = new FormData();
    form.forEach((v, k) => { if (k !== "file") rest.append(k, v); });
    rest.set("chunked", "1");
    const res = await send("POST", `/api/admin${path}`, rest, { "X-Upload-Id": id, "X-Upload-Name": encodeURIComponent(file.name), "X-Upload-Size": String(file.size) }, undefined, 0, signal);
    if (res.status === 200) onProgress(100);
    return res;
  } finally {
    note(noteKey, "");
  }
}

// آپلود با نوار پیشرفت. فایل‌های اثر (مسیرهای /media) تکه‌تکه و قابل ادامه فرستاده می‌شوند؛ تصویرها یکجا.
export async function upload(path: string, form: FormData, onProgress: (pct: number) => void): Promise<UpRes> {
  // تا پایان آپلود، بستن یا تازه‌سازی صفحه هشدار می‌دهد
  const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
  window.addEventListener("beforeunload", warn);
  try {
    const file = form.get("file");
    if (path.startsWith("/media") && file instanceof File && file.size > 0) return await chunked(path, form, file, onProgress);
    return await send("POST", `/api/admin${path}`, form, {}, (n, t) => onProgress(Math.round((n / t) * 100)));
  } finally {
    window.removeEventListener("beforeunload", warn);
  }
}

// آپلود یک فایل به «مدیریت رسانه» (همیشه تکه‌تکه و قابل ادامه، با امکان لغو)
export async function uploadToLibrary(file: File, folder: number | null, onProgress: (pct: number) => void, signal?: AbortSignal): Promise<UpRes> {
  const fd = new FormData();
  if (folder) fd.set("folder_id", String(folder));
  if (file.size === 0) return { status: 400, data: { error: "فایل خالی است" } };
  return chunked("/library/files", fd, file, onProgress, { purpose: "library", signal, quiet: true });
}

// منبع فایل یک اثر: فایل تازه از رایانه، یا فایلی که از «مدیریت رسانه» انتخاب شده
export type LibRef = { lib: number; name: string; kind: string };
export type FileSrc = File | LibRef;
export const isLibRef = (s: unknown): s is LibRef => !!s && typeof s === "object" && "lib" in (s as object);
export const srcName = (s?: FileSrc | null) => (!s ? "" : isLibRef(s) ? s.name : s.name);

// مثل upload، ولی اگر فایل از کتابخانه باشد چیزی آپلود نمی‌شود و سرور خودش از روی فایل کتابخانه کپی می‌سازد
export async function uploadSrc(path: string, form: FormData, src: FileSrc, onProgress: (pct: number) => void): Promise<UpRes> {
  if (!isLibRef(src)) { form.set("file", src); return upload(path, form, onProgress); }
  form.delete("file");
  onProgress(50);
  const res = await send("POST", `/api/admin${path}`, form, { "X-Library-File": String(src.lib) });
  if (res.status === 200) onProgress(100);
  return res;
}

// پیام خطای قابل‌فهم برای آپلود ناموفق
export function uploadError(res: { status: number; data: any }, fallback = "آپلود ناموفق بود."): string {
  if (res.data?.error) return res.data.error;
  if (res.status === -1) return "لغو شد.";
  if (res.status === 0) return "اتصال اینترنت قطع شد یا سرور در دسترس نیست. اگر همان فایل را دوباره انتخاب کنید، آپلود از همان‌جا ادامه پیدا می‌کند.";
  if (res.status === 408) return "زمان دریافت فایل در سرور تمام شد؛ مطمئن شوید نسخه تازه web ساخته شده است و دوباره تلاش کنید.";
  if (res.status === 413) return "حجم فایل از سقف مجاز سرور (reverse proxy) بیشتر است.";
  if (res.status === 401 || res.status === 403) return "نشست شما منقضی شده است؛ دوباره وارد شوید.";
  return `${fallback} (کد ${res.status})`;
}

export const STATUS_FA: Record<string, string> = {
  uploaded: "در صف پردازش", processing: "در حال پردازش", draft: "پیش‌نویس", published: "منتشرشده", failed: "ناموفق",
};
