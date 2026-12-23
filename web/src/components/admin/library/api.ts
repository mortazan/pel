// کلاینت «مدیریت رسانه»
export type LibFile = {
  id: number; folder_id: number | null; name: string; kind: string; mime: string; ext: string; size: number;
  width: number | null; height: number | null; duration_sec: number | null; public: boolean; locked: boolean; has_thumb: boolean;
  url?: string; folder?: string; uploader?: string; created_at: string; updated_at: string;
  alt?: string; title?: string;
};
export type LibFolder = { id: number; name: string; created_at: string; files: number; folders: number; bytes: number };
export type Crumb = { id: number; name: string };
export type TreeNode = { id: number; parent_id: number | null; name: string; files: number };
export type ListRes = { folders: LibFolder[]; files: LibFile[]; total: number; crumbs: Crumb[]; usage: { files: number; bytes: number } };
export type Use = { label: string; title: string };

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T | any }> {
  try {
    const r = await fetch(`/api/admin/library${path}`, {
      method, credentials: "same-origin", cache: "no-store",
      headers: { "X-Requested-With": "plan3", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data: any = null;
    try { data = await r.json(); } catch {}
    return { status: r.status, data };
  } catch {
    return { status: 0, data: { error: "اتصال به سرور برقرار نشد." } };
  }
}

export const KIND_FA: Record<string, string> = { image: "تصویر", audio: "صوت", video: "ویدئو", doc: "PDF", text: "متن" };
export const KIND_ICON: Record<string, string> = { image: "image", audio: "audio", video: "video", doc: "pdf", text: "doc" };
// پسوندهای مجاز هر نوع (برای input فایل)
export const KIND_ACCEPT: Record<string, string> = {
  image: "image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif",
  audio: "audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus",
  video: "video/*,.mp4,.mov,.mkv,.webm",
  doc: "application/pdf,.pdf",
  text: ".txt,.lrc,.srt,.vtt,text/plain",
};

const fa = (n: number, d = 0) => n.toLocaleString("fa-IR", { maximumFractionDigits: d });
export function fmtSize(n: number) {
  if (n < 1024) return `${fa(n)} بایت`;
  if (n < 1024 ** 2) return `${fa(n / 1024)} کیلوبایت`;
  if (n < 1024 ** 3) return `${fa(n / 1024 ** 2, 1)} مگابایت`;
  return `${fa(n / 1024 ** 3, 2)} گیگابایت`;
}
export const fmtDate = (s: string) => new Date(s).toLocaleDateString("fa-IR", { year: "numeric", month: "short", day: "numeric" });
export const fmtDateTime = (s: string) => new Date(s).toLocaleString("fa-IR", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
export function fmtDur(s?: number | null) {
  if (!s) return "";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (v: number) => String(v).padStart(2, "0");
  return (h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}
export const thumbURL = (f: LibFile) => `/api/admin/library/files/${f.id}/thumb`;
export const rawURL = (f: LibFile, inline = false) => `/api/admin/library/raw?id=${f.id}${inline ? "&inline=1" : ""}`;
export const fileLabel = (f: LibFile) => f.name + f.ext;

// کلیپ‌بورد کپی/برش؛ بین صفحه مدیریت و پنجره انتخاب فایل مشترک است
export type Clip = { mode: "copy" | "cut"; files: number[]; folders: number[]; count: number } | null;
let clip: Clip = null;
const subs = new Set<(c: Clip) => void>();
export const getClip = () => clip;
export function setClip(c: Clip) { clip = c; subs.forEach((f) => f(c)); }
export function onClip(f: (c: Clip) => void) { subs.add(f); return () => { subs.delete(f); }; }

// ---------- جست‌وجوی پوشه ----------
export const normFa = (s: string) => s.replace(/[\u064A\u0649]/g, "ی").replace(/\u0643/g, "ک").replace(/[\u200c\u200f\u200e\u064B-\u0652]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
export function folderPath(tree: TreeNode[], id: number): string[] {
  const by = new Map(tree.map((n) => [n.id, n]));
  const out: string[] = []; let cur = by.get(id); let guard = 0;
  while (cur && guard++ < 64) { out.unshift(cur.name); cur = cur.parent_id ? by.get(cur.parent_id) : undefined; }
  return out;
}
export function findFolders(tree: TreeNode[], q: string, limit = 200): { node: TreeNode; path: string[] }[] {
  const nq = normFa(q); if (!nq) return [];
  const words = nq.split(" ");
  const res = tree.filter((n) => { const nn = normFa(n.name); return words.every((w) => nn.includes(w)); })
    .map((node) => ({ node, path: folderPath(tree, node.id) }));
  res.sort((a, b) => { const an = normFa(a.node.name), bn = normFa(b.node.name); const as = an.startsWith(nq) ? 0 : 1, bs = bn.startsWith(nq) ? 0 : 1; return as - bs || a.path.length - b.path.length || an.localeCompare(bn, "fa"); });
  return res.slice(0, limit);
}
