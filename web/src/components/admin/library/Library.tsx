"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as RDragEvent, MouseEvent as RMouseEvent, ReactNode } from "react";
import Icon from "@/components/Icon";
import { uploadToLibrary, uploadError } from "@/lib/admin";
import {
  api, Clip, Crumb, fileLabel, fmtDate, fmtDateTime, fmtDur, fmtSize, getClip, KIND_ACCEPT, KIND_FA, KIND_ICON,
  LibFile, LibFolder, ListRes, onClip, rawURL, setClip, thumbURL, TreeNode, Use, findFolders, folderPath, normFa,
} from "./api";

// نشان‌دادن بخش منطبق نام پوشه
export function Hl({ text, q }: { text: string; q: string }) {
  const nq = normFa(q).split(" ")[0];
  if (!nq) return <>{text}</>;
  const nt = normFa(text);
  const i = nt.indexOf(nq);
  // اگر نرمال‌سازی طول را عوض کرده باشد، بدون برجسته‌سازی
  if (i < 0 || nt.length !== text.length) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + nq.length)}</mark>{text.slice(i + nq.length)}</>;
}

const folderPathStr = (tree: TreeNode[], id: number) => folderPath(tree, id).join(" / ");

function FolderFind({ value, onChange, autoFocus, onEnter }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; onEnter?: () => void }) {
  return (
    <label className="lib-ffind" onClick={(e) => e.stopPropagation()}>
      <Icon name="search" size={15} />
      <input type="search" value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} placeholder="جست‌وجوی پوشه…" aria-label="جست‌وجوی پوشه"
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape" && value) { e.preventDefault(); onChange(""); } if (e.key === "Enter") { e.preventDefault(); onEnter?.(); } }} />
      {value && <button type="button" className="lib-ffind-x" aria-label="پاک کردن" onClick={() => onChange("")}><Icon name="close" size={13} /></button>}
    </label>
  );
}

type View = "lg" | "sm" | "list" | "details";
// تصویرهایی که به WebP تبدیل می‌شوند (GIF ممکن است متحرک باشد)
export const webpable = (f: LibFile) => f.kind === "image" && [".jpg", ".jpeg", ".png"].includes(f.ext) && !f.locked;
type WebpRes = { converted: number; saved: number; skipped: number; failed: { id: number; error: string }[]; files: LibFile[] };
export function webpMsg(r: WebpRes) {
  const fa = (n: number) => n.toLocaleString("fa-IR");
  const parts: string[] = [];
  if (r.converted) parts.push(`${fa(r.converted)} تصویر به WebP تبدیل شد؛ ${fmtSize(r.saved)} کمتر`);
  if (r.skipped) parts.push(`${fa(r.skipped)} تصویر با WebP کوچک‌تر نمی‌شد و دست‌نخورده ماند`);
  if (r.failed.length) parts.push(`${fa(r.failed.length)} مورد ناموفق: ${r.failed[0].error}`);
  return parts.join(" · ") || "تصویری برای تبدیل نبود";
}
type SortKey = "date" | "name" | "size" | "type";
type Up = { key: string; file: File; folder: number | null; pct: number; st: "wait" | "up" | "done" | "err" | "cancel"; err?: string; ctrl?: AbortController };
type Dlg =
  | { t: "prompt"; title: string; label: string; value: string; ok: string; run: (v: string) => Promise<string | void> }
  | { t: "delete"; files: number[]; folders: number[]; inUse?: { id: number; name: string; usage: string }[]; err?: string }
  | { t: "move"; mode: "move" | "copy"; files: number[]; folders: number[] }
  | null;

const DRAG = "application/x-p3lib";
const PAGE = 120;
const VIEWS: [View, string, string][] = [["lg", "gridlg", "تامبنیل بزرگ"], ["sm", "gridsm", "تامبنیل کوچک"], ["list", "rows", "فهرست"], ["details", "list", "جزئیات"]];
const SORTS: [SortKey, string][] = [["date", "تاریخ"], ["name", "نام"], ["size", "حجم"], ["type", "نوع"]];
const ls = (k: string, d: string) => { try { return localStorage.getItem(`p3lib.${k}`) || d; } catch { return d; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(`p3lib.${k}`, v); } catch {} };
const fk = (id: number) => `f${id}`, dk = (id: number) => `d${id}`;
const coarse = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

export type LibraryProps = {
  mode?: "manage" | "pick";
  accept?: string[]; // نوع‌های مجاز در حالت انتخاب: image, audio, video, doc, text
  multiple?: boolean;
  onPick?: (files: LibFile[]) => void;
  onCancel?: () => void;
};

export default function Library({ mode = "manage", accept, multiple = false, onPick, onCancel }: LibraryProps) {
  const pick = mode === "pick";
  const [folder, setFolder] = useState<number | null>(() => (pick ? (Number(ls("pickFolder", "0")) || null) : null));
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [fq, setFq] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState<SortKey>(() => ls("sort", "date") as SortKey);
  const [dir, setDir] = useState<"asc" | "desc">(() => ls("dir", "desc") as "asc" | "desc");
  const [view, setView] = useState<View>(() => ls(pick ? "pview" : "view", "lg") as View);
  const [data, setData] = useState<ListRes | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState("");
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [osDrag, setOsDrag] = useState(false);
  const [ups, setUps] = useState<Up[]>([]);
  const [upsOpen, setUpsOpen] = useState(true);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [webpBusy, setWebpBusy] = useState(false);
  const [clip, setClipState] = useState<Clip>(getClip());
  const [sheet, setSheet] = useState(false);
  const [tools, setTools] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const reqId = useRef(0);
  const autoSel = useRef<Set<number>>(new Set());

  const kinds = accept?.length ? accept : ["image", "audio", "video", "doc", "text"];
  const kindParam = kind || (accept?.length ? accept.join(",") : "");
  const acceptAttr = kinds.map((k) => KIND_ACCEPT[k]).join(",");
  const okKind = (f: LibFile) => !accept?.length || accept.includes(f.kind);

  useEffect(() => onClip(setClipState), []);
  useEffect(() => { const t = setTimeout(() => setQd(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), toast.length > 45 ? 5200 : 2600); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { lsSet("sort", sort); lsSet("dir", dir); }, [sort, dir]);
  useEffect(() => { lsSet(pick ? "pview" : "view", view); }, [view, pick]);
  useEffect(() => { if (pick) lsSet("pickFolder", String(folder ?? 0)); }, [folder, pick]);

  const query = useCallback((offset: number) => {
    const p = new URLSearchParams({ sort, dir, offset: String(offset), limit: String(PAGE) });
    if (folder) p.set("folder", String(folder));
    if (qd) p.set("q", qd);
    if (kindParam) p.set("kind", kindParam);
    return `?${p}`;
  }, [folder, qd, kindParam, sort, dir]);

  const load = useCallback(async (keepSel = false) => {
    const my = ++reqId.current;
    setLoading(true); setErr("");
    const r = await api<ListRes>("GET", query(0));
    if (my !== reqId.current) return;
    setLoading(false);
    if (r.status !== 200) {
      if (r.status === 404 && folder) { setFolder(null); return; }
      setErr(r.data?.error || "بارگذاری فهرست ناموفق بود."); return;
    }
    setData(r.data);
    if (!keepSel) { setSel(new Set()); setAnchor(null); }
  }, [query, folder]);

  const loadTree = useCallback(async () => {
    const r = await api<TreeNode[]>("GET", "/tree");
    if (r.status === 200) setTree(r.data || []);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadTree(); }, [loadTree]);

  // بارگذاری تدریجی هنگام پایین رفتن
  const loadMore = useCallback(async () => {
    if (!data || more || data.files.length >= data.total) return;
    setMore(true);
    const my = reqId.current;
    const r = await api<ListRes>("GET", query(data.files.length));
    setMore(false);
    if (my !== reqId.current || r.status !== 200) return;
    setData((d) => d && { ...d, files: [...d.files, ...r.data.files.filter((f: LibFile) => !d.files.some((x) => x.id === f.id))] });
  }, [data, more, query]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) loadMore(); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  // باز بودن شاخه‌های درخت تا پوشه جاری
  useEffect(() => {
    if (!data?.crumbs?.length) return;
    setOpen((o) => { const n = new Set(o); data.crumbs.forEach((c) => n.add(c.id)); return n; });
  }, [data?.crumbs]);

  const folders = useMemo(() => (qd || kind ? [] : data?.folders ?? []), [data, qd, kind]);
  const files = data?.files ?? [];
  const order = useMemo(() => [...folders.map((d) => dk(d.id)), ...files.map((f) => fk(f.id))], [folders, files]);
  const selFiles = files.filter((f) => sel.has(fk(f.id)));
  const selFolders = folders.filter((d) => sel.has(dk(d.id)));
  const single = sel.size === 1 && selFiles.length === 1 ? selFiles[0] : null;
  const pickable = selFiles.filter(okKind);

  function go(id: number | null) {
    setFolder(id); setQ(""); setQd(""); setSheet(false);
  }

  // ---------- انتخاب ----------
  function clickItem(e: RMouseEvent, key: string) {
    e.stopPropagation();
    const isBox = (e.target as HTMLElement).closest(".lib-chk");
    if (e.shiftKey && anchor) {
      const a = order.indexOf(anchor), b = order.indexOf(key);
      if (a >= 0 && b >= 0) {
        const [s, t] = a < b ? [a, b] : [b, a];
        const n = new Set(e.ctrlKey || e.metaKey ? sel : []);
        order.slice(s, t + 1).forEach((k) => n.add(k));
        setSel(n); return;
      }
    }
    if (e.ctrlKey || e.metaKey || isBox || (coarse() && sel.size > 0) || (pick && multiple && key.startsWith("f"))) {
      const n = new Set(sel);
      n.has(key) ? n.delete(key) : n.add(key);
      setSel(n); setAnchor(key); return;
    }
    if (coarse() && key.startsWith("d")) { go(Number(key.slice(1))); return; }
    setSel(new Set([key])); setAnchor(key);
  }
  function dblItem(key: string) {
    if (key.startsWith("d")) { go(Number(key.slice(1))); return; }
    const f = files.find((x) => fk(x.id) === key);
    if (!f) return;
    if (pick) { if (okKind(f)) onPick?.([f]); }
    else { setSel(new Set([key])); setSheet(true); }
  }
  let pressT: ReturnType<typeof setTimeout> | undefined;
  const press = (key: string) => ({
    onTouchStart: () => { pressT = setTimeout(() => { setSel((s) => new Set(s).add(key)); setAnchor(key); navigator.vibrate?.(15); }, 450); },
    onTouchEnd: () => clearTimeout(pressT),
    onTouchMove: () => clearTimeout(pressT),
  });

  // ---------- عملیات ----------
  const ids = () => ({ files: selFiles.map((f) => f.id), folders: selFolders.map((d) => d.id) });
  const refresh = async () => { await Promise.all([load(), loadTree()]); };

  async function toWebp(list: LibFile[]) {
    const ok = list.filter(webpable);
    if (!ok.length || webpBusy) return;
    setWebpBusy(true);
    setToast(`در حال تبدیل ${ok.length.toLocaleString("fa-IR")} تصویر به WebP…`);
    const r = await api<WebpRes>("POST", "/webp", { files: ok.map((f) => f.id) });
    setWebpBusy(false);
    if (r.status !== 200) { setToast(r.data?.error || "تبدیل ناموفق بود"); return; }
    const m = new Map<number, LibFile>(r.data.files.map((f: LibFile) => [f.id, f]));
    setData((d) => d && { ...d, files: d.files.map((x) => m.get(x.id) || x), usage: { ...d.usage, bytes: Math.max(0, d.usage.bytes - r.data.saved) } });
    setToast(webpMsg(r.data));
  }
  function newFolder() {
    setDlg({
      t: "prompt", title: "پوشه تازه", label: "نام پوشه", value: "", ok: "ساخت پوشه",
      run: async (name) => {
        const r = await api("POST", "/folders", { name, parent_id: folder });
        if (r.status !== 200) return r.data?.error || "ساخت پوشه ناموفق بود.";
        setToast("پوشه ساخته شد."); refresh();
      },
    });
  }
  function rename() {
    const f = selFiles[0], d = selFolders[0];
    if (sel.size !== 1 || (!f && !d)) return;
    setDlg({
      t: "prompt", title: "تغییر نام", label: f ? `نام فایل (پسوند ${f.ext} حفظ می‌شود)` : "نام پوشه", value: f ? f.name : d!.name, ok: "ذخیره",
      run: async (name) => {
        const r = f ? await api("PUT", `/files/${f.id}`, { name }) : await api("PUT", `/folders/${d!.id}`, { name });
        if (r.status !== 200) return r.data?.error || "تغییر نام ناموفق بود.";
        setToast("نام تغییر کرد."); load(true); if (d) loadTree();
      },
    });
  }
  async function doDelete(force = false) {
    if (dlg?.t !== "delete") return;
    const r = await api("POST", "/delete", { files: dlg.files, folders: dlg.folders, force });
    if (r.status === 409 && r.data?.in_use) { setDlg({ ...dlg, inUse: r.data.in_use, err: r.data.error }); return; }
    if (r.status !== 200) { setDlg({ ...dlg, err: r.data?.error || "حذف ناموفق بود." }); return; }
    setDlg(null); setToast("حذف شد."); refresh();
  }
  async function transfer(m: "move" | "copy", target: number | null, its = ids()) {
    if (!its.files.length && !its.folders.length) return;
    if (m === "move" && its.folders.includes(target ?? -1)) return;
    const r = await api("POST", `/${m}`, { ...its, target });
    if (r.status !== 200) { setToast(r.data?.error || "انجام نشد."); return false; }
    setToast(m === "move" ? "منتقل شد." : "کپی شد."); refresh();
    return true;
  }
  function copyCut(m: "copy" | "cut") {
    const its = ids();
    if (!its.files.length && !its.folders.length) return;
    setClip({ mode: m, ...its, count: its.files.length + its.folders.length });
    setToast(m === "copy" ? "کپی شد؛ در پوشه مقصد «چسباندن» را بزنید." : "برش خورد؛ در پوشه مقصد «چسباندن» را بزنید.");
  }
  async function paste() {
    const c = getClip();
    if (!c) return;
    const ok = await transfer(c.mode === "cut" ? "move" : "copy", folder, { files: c.files, folders: c.folders });
    if (ok && c.mode === "cut") setClip(null);
  }
  function download(list = selFiles) {
    list.forEach((f, i) => setTimeout(() => {
      const a = document.createElement("a");
      a.href = rawURL(f); a.download = fileLabel(f); document.body.appendChild(a); a.click(); a.remove();
    }, i * 350));
  }
  async function copyLink(f: LibFile) {
    const url = f.url || new URL(rawURL(f, true), location.origin).toString();
    try { await navigator.clipboard.writeText(url); setToast(f.public ? "نشانی عمومی کپی شد." : "نشانی (فقط برای مدیران) کپی شد."); }
    catch { setToast(url); }
  }
  async function importOld() {
    setTools(false);
    const r = await api("POST", "/import");
    if (r.status !== 200) { setToast(r.data?.error || "انجام نشد."); return; }
    setToast(`${(r.data?.added ?? 0).toLocaleString("fa-IR")} فایل موجود به کتابخانه اضافه شد.`); refresh();
  }

  // ---------- آپلود چندتایی ----------
  function addUploads(list: FileList | File[], target = folder) {
    const arr = Array.from(list).filter((f) => f.size > 0);
    if (!arr.length) return;
    setUps((u) => [...u.filter((x) => x.st !== "done"), ...arr.map((file) => ({ key: Math.random().toString(36).slice(2), file, folder: target, pct: 0, st: "wait" as const }))]);
    setUpsOpen(true);
  }
  const patch = (key: string, p: Partial<Up>) => setUps((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const curFolder = useRef(folder); curFolder.current = folder;
  useEffect(() => {
    const running = ups.filter((u) => u.st === "up").length;
    const next = ups.filter((u) => u.st === "wait").slice(0, Math.max(0, 3 - running));
    next.forEach((u) => {
      const ctrl = new AbortController();
      patch(u.key, { st: "up", ctrl, pct: 0, err: undefined });
      uploadToLibrary(u.file, u.folder, (pct) => patch(u.key, { pct }), ctrl.signal).then((r) => {
        if (r.status === 200 && r.data?.id) {
          patch(u.key, { st: "done", pct: 100 });
          const f: LibFile = r.data;
          if (pick && okKind(f)) autoSel.current.add(f.id);
          if ((u.folder ?? null) === (curFolder.current ?? null)) {
            setData((d) => d && !d.files.some((x) => x.id === f.id) ? { ...d, files: [f, ...d.files], total: d.total + 1, usage: { files: d.usage.files + 1, bytes: d.usage.bytes + f.size } } : d);
          }
        } else if (r.status === -1) patch(u.key, { st: "cancel" });
        else patch(u.key, { st: "err", err: uploadError(r) });
      });
    });
  }, [ups]); // eslint-disable-line react-hooks/exhaustive-deps
  // در حالت انتخاب، فایل‌های تازه آپلودشده خودکار انتخاب می‌شوند
  useEffect(() => {
    if (!pick || !autoSel.current.size) return;
    const got = files.filter((f) => autoSel.current.has(f.id));
    if (!got.length) return;
    setSel((s) => {
      const n = multiple ? new Set(s) : new Set<string>();
      (multiple ? got : got.slice(0, 1)).forEach((f) => n.add(fk(f.id)));
      return n;
    });
    autoSel.current.clear();
  }, [files, pick, multiple]);
  const allDone = ups.length > 0 && !ups.some((u) => u.st === "up" || u.st === "wait");
  const hasErr = ups.some((u) => u.st === "err");
  useEffect(() => {
    if (!allDone) return;
    loadTree();
    if (hasErr) return;
    const t = setTimeout(() => setUpsOpen(false), 2500);
    return () => clearTimeout(t);
  }, [allDone, hasErr, loadTree]);
  useEffect(() => {
    const busy = ups.some((u) => u.st === "up" || u.st === "wait");
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [ups]);

  // ---------- کشیدن و رها کردن ----------
  function dragStart(e: RDragEvent, key: string) {
    let s = sel;
    if (!sel.has(key)) { s = new Set([key]); setSel(s); }
    const its = { files: [...s].filter((k) => k[0] === "f").map((k) => +k.slice(1)), folders: [...s].filter((k) => k[0] === "d").map((k) => +k.slice(1)) };
    e.dataTransfer.setData(DRAG, JSON.stringify(its));
    e.dataTransfer.effectAllowed = "copyMove";
    const n = its.files.length + its.folders.length;
    const g = document.createElement("div");
    g.className = "lib-ghost"; g.textContent = n > 1 ? `${n.toLocaleString("fa-IR")} مورد` : "۱ مورد";
    document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0);
  }
  const dropTarget = (id: number | null, key: string) => ({
    onDragOver: (e: RDragEvent) => {
      const t = e.dataTransfer.types;
      if (!t.includes(DRAG) && !t.includes("Files")) return;
      e.preventDefault(); e.stopPropagation();
      e.dataTransfer.dropEffect = t.includes("Files") || e.ctrlKey || e.altKey ? "copy" : "move";
      if (dropOn !== key) setDropOn(key);
    },
    onDragLeave: (e: RDragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDropOn((k) => (k === key ? null : k)); },
    onDrop: (e: RDragEvent) => {
      e.preventDefault(); e.stopPropagation(); setDropOn(null); setOsDrag(false);
      if (e.dataTransfer.files?.length) { addUploads(e.dataTransfer.files, id); return; }
      const raw = e.dataTransfer.getData(DRAG);
      if (!raw) return;
      const its = JSON.parse(raw);
      if (its.folders.includes(id)) return;
      transfer(e.ctrlKey || e.altKey ? "copy" : "move", id, its);
    },
  });
  const areaDrop = {
    onDragOver: (e: RDragEvent) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOsDrag(true); } },
    onDragLeave: (e: RDragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOsDrag(false); },
    onDrop: (e: RDragEvent) => { e.preventDefault(); setOsDrag(false); if (e.dataTransfer.files?.length) addUploads(e.dataTransfer.files); },
  };

  // ---------- صفحه‌کلید ----------
  function onKey(e: React.KeyboardEvent) {
    const tag = (e.target as HTMLElement).tagName;
    if (dlg || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); setSel(new Set(pick && !multiple ? [] : order)); }
    else if (e.key === "Escape") setSel(new Set());
    else if (pick) { if (e.key === "Enter" && pickable.length) onPick?.(multiple ? pickable : pickable.slice(0, 1)); }
    else if (e.key === "Delete" && sel.size) setDlg({ t: "delete", ...ids() });
    else if (e.key === "F2") { e.preventDefault(); rename(); }
    else if (mod && e.key.toLowerCase() === "c") copyCut("copy");
    else if (mod && e.key.toLowerCase() === "x") copyCut("cut");
    else if (mod && e.key.toLowerCase() === "v") paste();
    else if (e.key === "Enter" && sel.size === 1) dblItem([...sel][0]);
    else if (e.key === "Backspace" && data?.crumbs?.length) go(data.crumbs.length > 1 ? data.crumbs[data.crumbs.length - 2].id : null);
  }

  // ---------- نمایش ----------
  const crumbs: Crumb[] = data?.crumbs ?? [];
  const sortBy = (k: SortKey) => { if (sort === k) setDir(dir === "asc" ? "desc" : "asc"); else { setSort(k); setDir(k === "date" || k === "size" ? "desc" : "asc"); } };
  const busyUps = ups.filter((u) => u.st === "up" || u.st === "wait").length;

  const Thumb = ({ f }: { f: LibFile }) => (
    <span className={`lib-th k-${f.kind}`}>
      {f.has_thumb ? <img src={thumbURL(f)} alt="" loading="lazy" draggable={false} /> : <Icon name={KIND_ICON[f.kind] || "file"} size={view === "lg" ? 34 : 24} />}
      {f.kind !== "image" && f.has_thumb && <i className="lib-badge"><Icon name={KIND_ICON[f.kind]} size={13} /></i>}
      {f.duration_sec ? <i className="lib-dur">{fmtDur(f.duration_sec)}</i> : null}
      {f.locked && <i className="lib-lock" title="فایل اصلی اثر؛ قابل حذف نیست"><Icon name="lock" size={12} /></i>}
    </span>
  );
  const meta = (f: LibFile) => [KIND_FA[f.kind], fmtSize(f.size), f.width ? `${f.width.toLocaleString("fa-IR")}×${f.height?.toLocaleString("fa-IR")}` : ""].filter(Boolean).join(" · ");
  const Chk = ({ on }: { on: boolean }) => <span className={`lib-chk${on ? " on" : ""}`} role="checkbox" aria-checked={on}><Icon name="check" size={13} /></span>;

  const itemProps = (key: string, dragOK = !pick) => ({
    "data-key": key,
    className: "",
    onClick: (e: RMouseEvent) => clickItem(e, key),
    onDoubleClick: () => dblItem(key),
    draggable: dragOK,
    onDragStart: (e: RDragEvent) => dragStart(e, key),
    onDragEnd: () => setDropOn(null),
    ...press(key),
  });

  const cls = (key: string, extra = "") => `lib-it${sel.has(key) ? " sel" : ""}${dropOn === key ? " drop" : ""}${clip?.mode === "cut" && ((key[0] === "f" && clip.files.includes(+key.slice(1))) || (key[0] === "d" && clip.folders.includes(+key.slice(1)))) ? " cut" : ""} ${extra}`;

  const fHits = useMemo(() => findFolders(tree, fq), [tree, fq]);

  function renderTree(parent: number | null, depth: number): ReactNode {
    const kids = tree.filter((n) => (n.parent_id ?? null) === parent);
    if (!kids.length) return null;
    return (
      <ul>
        {kids.map((n) => {
          const has = tree.some((x) => x.parent_id === n.id);
          const isOpen = open.has(n.id);
          return (
            <li key={n.id}>
              <div className={`lib-tn${folder === n.id ? " cur" : ""}${dropOn === `t${n.id}` ? " drop" : ""}`} style={{ paddingInlineStart: 8 + depth * 14 }}
                onClick={() => go(n.id)} {...(!pick ? dropTarget(n.id, `t${n.id}`) : {})}>
                <button type="button" className={`lib-tg${has ? "" : " no"}${isOpen ? " open" : ""}`} aria-label="باز و بسته"
                  onClick={(e) => { e.stopPropagation(); setOpen((o) => { const s = new Set(o); s.has(n.id) ? s.delete(n.id) : s.add(n.id); return s; }); }}>
                  <Icon name="chevdown" size={14} />
                </button>
                <Icon name="folder" size={17} /><span>{n.name}</span>{n.files > 0 && <small>{n.files.toLocaleString("fa-IR")}</small>}
              </div>
              {has && isOpen && renderTree(n.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  const empty = !loading && !folders.length && !files.length;


  return (
    <div className={`lib lib-${mode}`} ref={root} tabIndex={0} onKeyDown={onKey} onClick={() => { setTools(false); }}>
      {/* نوار ابزار */}
      <div className="lib-bar">
        <div className="lib-bar-a">
          <button type="button" className="btn pri" onClick={(e) => { e.stopPropagation(); fileIn.current?.click(); }}><Icon name="upload" size={17} />آپلود فایل</button>
          <input ref={fileIn} type="file" multiple accept={acceptAttr} hidden onChange={(e) => { if (e.target.files) addUploads(e.target.files); e.target.value = ""; }} />
          <button type="button" className="btn" onClick={(e) => { e.stopPropagation(); newFolder(); }}><Icon name="folderplus" size={17} /><span className="lib-hm">پوشه تازه</span></button>
          {clip && <button type="button" className="btn" onClick={paste} title="چسباندن در این پوشه"><Icon name="paste" size={17} /><span className="lib-hm">چسباندن</span> ({clip.count.toLocaleString("fa-IR")})</button>}
        </div>
        <label className="lib-search">
          <Icon name="search" size={17} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در همه فایل‌ها…" />
        </label>
        <div className="lib-bar-b">
          {kinds.length > 1 && (
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع فایل">
              <option value="">همه انواع</option>
              {kinds.map((k) => <option key={k} value={k}>{KIND_FA[k]}</option>)}
            </select>
          )}
          <div className="lib-sort">
            <span className="lib-sort-l"><Icon name="sort" size={16} /></span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="مرتب‌سازی" title="مرتب‌سازی">
              {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button type="button" className="lib-dirbtn" onClick={() => setDir(dir === "asc" ? "desc" : "asc")} title={dir === "asc" ? "صعودی" : "نزولی"}>
              <span className={`lib-dir d-${dir}`}><Icon name="up" size={16} /></span>
            </button>
          </div>
          <div className="lib-views" role="radiogroup" aria-label="نحوه نمایش">
            {VIEWS.map(([v, ic, l]) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)} title={l}><Icon name={ic} size={17} /></button>
            ))}
          </div>
          {!pick && (
            <div className="lib-more">
              <button type="button" className="ibtn" onClick={(e) => { e.stopPropagation(); setTools(!tools); }} aria-label="ابزارهای بیشتر"><Icon name="dots" size={18} /></button>
              {tools && (
                <div className="lib-menu" onClick={(e) => e.stopPropagation()}>
                  <button type="button" onClick={importOld}><Icon name="layers" size={16} />افزودن فایل‌های موجود سایت</button>
                  <button type="button" onClick={() => { setTools(false); refresh(); }}><Icon name="refresh" size={16} />تازه‌سازی</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="lib-body">
        {/* درخت پوشه‌ها */}
        <aside className="lib-side">
          <div className={`lib-tn root${folder === null ? " cur" : ""}${dropOn === "troot" ? " drop" : ""}`} onClick={() => go(null)} {...(!pick ? dropTarget(null, "troot") : {})}>
            <Icon name="image" size={17} /><span>همه رسانه‌ها</span>
          </div>
          {tree.length > 0 && <FolderFind value={fq} onChange={setFq} onEnter={() => { if (fHits[0]) { go(fHits[0].node.id); } }} />}
          {fq.trim() ? (
            <div className="lib-fres" role="list" aria-label="نتایج جست‌وجوی پوشه">
              {fHits.length === 0 ? <p className="lib-fnone">پوشه‌ای با این نام پیدا نشد.</p> : fHits.map(({ node: n, path }) => (
                <div key={n.id} role="listitem" className={`lib-tn lib-fhit${folder === n.id ? " cur" : ""}${dropOn === `t${n.id}` ? " drop" : ""}`} onClick={() => go(n.id)} {...(!pick ? dropTarget(n.id, `t${n.id}`) : {})} title={path.join(" / ")}>
                  <Icon name="folder" size={17} />
                  <span className="lib-fhit-t"><b><Hl text={n.name} q={fq} /></b>{path.length > 1 && <small>{path.slice(0, -1).join(" / ")}</small>}</span>
                  {n.files > 0 && <small className="lib-fhit-c">{n.files.toLocaleString("fa-IR")}</small>}
                </div>
              ))}
            </div>
          ) : renderTree(null, 0)}
          {data && <div className="lib-usage"><b>{data.usage.files.toLocaleString("fa-IR")}</b> فایل · {fmtSize(data.usage.bytes)}</div>}
        </aside>

        <section className={`lib-main${osDrag ? " os" : ""}`} {...areaDrop} onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("lib-items") || (e.target as HTMLElement).classList.contains("lib-table-wrap")) setSel(new Set()); }}>
          {/* مسیر */}
          <nav className="lib-crumbs" aria-label="مسیر">
            <button type="button" className={dropOn === "croot" ? "drop" : ""} onClick={() => go(null)} {...(!pick ? dropTarget(null, "croot") : {})}>همه رسانه‌ها</button>
            {crumbs.map((c, i) => (
              <span key={c.id} className="lib-cr"><Icon name="chevdown" size={13} />
                <button type="button" className={`${i === crumbs.length - 1 ? "cur" : ""}${dropOn === `c${c.id}` ? " drop" : ""}`} onClick={() => go(c.id)} {...(!pick && i < crumbs.length - 1 ? dropTarget(c.id, `c${c.id}`) : {})}>{c.name}</button>
              </span>
            ))}
            {qd && <span className="lib-qnote">نتایج جست‌وجوی «{qd}» در همه پوشه‌ها</span>}
            <span className="lib-count">{data ? `${(folders.length).toLocaleString("fa-IR")} پوشه · ${data.total.toLocaleString("fa-IR")} فایل` : ""}</span>
          </nav>

          {/* نوار عملیات انتخاب */}
          {sel.size > 0 && (
            <div className="lib-act">
              <b>{sel.size.toLocaleString("fa-IR")} مورد انتخاب شد</b>
              {!pick && <>
                {selFiles.length > 0 && <button type="button" onClick={() => download()}><Icon name="dl" size={16} /><span>دانلود</span></button>}
                {selFiles.some(webpable) && <button type="button" className="lib-webp-b" disabled={webpBusy} onClick={() => toWebp(selFiles)} title="تبدیل تصویرهای JPG و PNG انتخاب‌شده به WebP"><Icon name="refresh" size={16} /><span>تبدیل به WebP</span></button>}
                {sel.size === 1 && <button type="button" onClick={rename}><Icon name="edit" size={16} /><span>تغییر نام</span></button>}
                <button type="button" onClick={() => copyCut("copy")}><Icon name="copy" size={16} /><span>کپی</span></button>
                <button type="button" onClick={() => copyCut("cut")}><Icon name="cut" size={16} /><span>برش</span></button>
                <button type="button" onClick={() => setDlg({ t: "move", mode: "move", ...ids() })}><Icon name="move" size={16} /><span>انتقال به…</span></button>
                <button type="button" onClick={() => setDlg({ t: "move", mode: "copy", ...ids() })}><Icon name="layers" size={16} /><span>کپی در…</span></button>
                {single && <button type="button" className="lib-sheet-btn" onClick={() => setSheet(true)}><Icon name="info" size={16} /><span>جزئیات</span></button>}
                <button type="button" className="bad" onClick={() => setDlg({ t: "delete", ...ids() })}><Icon name="trash" size={16} /><span>حذف</span></button>
              </>}
              <button type="button" className="x" onClick={() => setSel(new Set())} aria-label="لغو انتخاب"><Icon name="close" size={16} /></button>
            </div>
          )}

          {err && <div className="notice bad">{err}</div>}

          {empty && !err ? (
            <div className="lib-empty" onClick={() => fileIn.current?.click()}>
              <span className="lib-empty-ic"><Icon name="upload" size={30} /></span>
              <b>{qd || kind ? "چیزی پیدا نشد" : "این پوشه خالی است"}</b>
              <small>{qd || kind ? "عبارت یا نوع دیگری را امتحان کنید." : "فایل‌ها را اینجا رها کنید یا برای انتخاب بزنید. چند فایل هم‌زمان پشتیبانی می‌شود."}</small>
            </div>
          ) : view === "details" ? (
            <div className="lib-table-wrap">
              <table className="lib-table">
                <thead>
                  <tr>
                    <th className="c-chk" />
                    {([["name", "نام"], ["type", "نوع"], ["size", "حجم"]] as [SortKey, string][]).map(([k, l]) => (
                      <th key={k} className={`c-${k} sortable${sort === k ? " on" : ""}`} onClick={() => sortBy(k)}>{l}{sort === k && <span className={`lib-dir d-${dir}`}><Icon name="up" size={13} /></span>}</th>
                    ))}
                    <th className="c-dim">ابعاد / مدت</th>
                    {qd && <th className="c-fold">پوشه</th>}
                    <th className={`c-date sortable${sort === "date" ? " on" : ""}`} onClick={() => sortBy("date")}>تاریخ{sort === "date" && <span className={`lib-dir d-${dir}`}><Icon name="up" size={13} /></span>}</th>
                  </tr>
                </thead>
                <tbody>
                  {folders.map((d) => (
                    <tr key={dk(d.id)} {...itemProps(dk(d.id))} className={cls(dk(d.id), "dir")} {...(!pick ? dropTarget(d.id, dk(d.id)) : {})}>
                      <td className="c-chk"><Chk on={sel.has(dk(d.id))} /></td>
                      <td className="c-name"><span className="lib-ni"><span className="lib-fic"><Icon name="folder" size={20} /></span><b>{d.name}</b></span></td>
                      <td className="c-type">پوشه</td>
                      <td className="c-size">{fmtSize(d.bytes)}</td>
                      <td className="c-dim">{(d.files + d.folders).toLocaleString("fa-IR")} مورد</td>
                      {qd && <td />}
                      <td className="c-date">{fmtDate(d.created_at)}</td>
                    </tr>
                  ))}
                  {files.map((f) => (
                    <tr key={fk(f.id)} {...itemProps(fk(f.id))} className={cls(fk(f.id), okKind(f) ? "" : "dim")}>
                      <td className="c-chk"><Chk on={sel.has(fk(f.id))} /></td>
                      <td className="c-name"><span className="lib-ni"><Thumb f={f} /><b title={fileLabel(f)}>{f.name}<em>{f.ext}</em></b></span></td>
                      <td className="c-type">{KIND_FA[f.kind]}</td>
                      <td className="c-size">{fmtSize(f.size)}</td>
                      <td className="c-dim">{f.width ? `${f.width.toLocaleString("fa-IR")}×${f.height?.toLocaleString("fa-IR")}` : fmtDur(f.duration_sec)}</td>
                      {qd && <td className="c-fold">{f.folder || "—"}</td>}
                      <td className="c-date">{fmtDate(f.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={`lib-items v-${view}`}>
              {folders.map((d) => (
                <div key={dk(d.id)} {...itemProps(dk(d.id))} className={cls(dk(d.id), "dir")} {...(!pick ? dropTarget(d.id, dk(d.id)) : {})}>
                  <Chk on={sel.has(dk(d.id))} />
                  <span className="lib-fold"><Icon name="folder" size={view === "lg" ? 46 : view === "sm" ? 32 : 22} /></span>
                  <span className="lib-nm"><b title={d.name}>{d.name}</b><small>{(d.files + d.folders).toLocaleString("fa-IR")} مورد{view === "list" ? ` · ${fmtSize(d.bytes)}` : ""}</small></span>
                </div>
              ))}
              {files.map((f) => (
                <div key={fk(f.id)} {...itemProps(fk(f.id))} className={cls(fk(f.id), okKind(f) ? "" : "dim")}>
                  <Chk on={sel.has(fk(f.id))} />
                  <Thumb f={f} />
                  <span className="lib-nm">
                    <b title={fileLabel(f)}>{f.name}{view === "list" && <em>{f.ext}</em>}</b>
                    <small>{view === "list" ? `${meta(f)} · ${fmtDate(f.created_at)}${qd && f.folder ? ` · ${f.folder}` : ""}` : view === "lg" ? `${fmtSize(f.size)} · ${fmtDate(f.created_at)}` : fmtSize(f.size)}</small>
                  </span>
                </div>
              ))}
            </div>
          )}
          <div ref={sentinel} className="lib-sentinel">{(loading || more) && <span className="lib-spin" />}</div>
        </section>
          {osDrag && <div className="lib-drop-ov"><Icon name="upload" size={38} /><b>رها کنید تا در «{crumbs.at(-1)?.name || "همه رسانه‌ها"}» آپلود شود</b></div>}

        {/* پنل جزئیات */}
        {single ? (
          <Details key={single.id} f={single} pick={pick} sheet={sheet} onClose={() => setSheet(false)} onCopy={copyLink} onDownload={(f) => download([f])}
            onDelete={(f) => setDlg({ t: "delete", files: [f.id], folders: [] })} onGo={(id) => go(id)}
            onRenamed={(f) => setData((d) => d && { ...d, files: d.files.map((x) => (x.id === f.id ? f : x)) })}
            onWebp={(f) => toWebp([f])} webpBusy={webpBusy} />
        ) : pick ? (
          <aside className="lib-info lib-info-empty">
            <Icon name="info" size={26} />
            <p>{sel.size > 1 ? `${sel.size.toLocaleString("fa-IR")} مورد انتخاب شده است.` : "یک فایل را انتخاب کنید تا پیش‌نمایش و مشخصاتش اینجا نمایش داده شود. با دوبار کلیک هم انتخاب می‌شود."}</p>
          </aside>
        ) : (
          <aside className="lib-info lib-info-empty">
            <Icon name="info" size={26} />
            <p>{sel.size > 1 ? `${sel.size.toLocaleString("fa-IR")} مورد انتخاب شده است.` : "برای دیدن جزئیات، یک فایل را انتخاب کنید."}</p>
            <ul className="lib-tips">
              <li>کشیدن فایل‌ها روی یک پوشه = انتقال (با Ctrl = کپی)</li>
              <li>Ctrl+C / Ctrl+X / Ctrl+V برای کپی، برش و چسباندن</li>
              <li>F2 تغییر نام · Delete حذف · Ctrl+A انتخاب همه</li>
            </ul>
          </aside>
        )}
      </div>

      {/* فوتر انتخاب */}
      {pick && (
        <div className="lib-pickbar">
          <span>{pickable.length ? (single ? <><b>{fileLabel(single)}</b> · {meta(single)}</> : `${pickable.length.toLocaleString("fa-IR")} فایل انتخاب شد`) : `یک ${accept?.length === 1 ? KIND_FA[accept[0]] : "فایل"} انتخاب یا آپلود کنید`}</span>
          <div>
            {onCancel && <button type="button" className="btn" onClick={onCancel}>انصراف</button>}
            <button type="button" className="btn pri" disabled={!pickable.length || (!multiple && pickable.length > 1) || busyUps > 0 && !pickable.length}
              onClick={() => onPick?.(multiple ? pickable : pickable.slice(0, 1))}><Icon name="check" size={17} />انتخاب</button>
          </div>
        </div>
      )}

      {/* صف آپلود */}
      {ups.length > 0 && (
        <div className={`lib-ups${upsOpen ? "" : " min"}`}>
          <div className="lib-ups-h" onClick={() => setUpsOpen(!upsOpen)}>
            <b>{busyUps ? `در حال آپلود ${busyUps.toLocaleString("fa-IR")} فایل…` : `آپلود ${ups.filter((u) => u.st === "done").length.toLocaleString("fa-IR")} فایل تمام شد`}</b>
            <span className="lib-ups-tot"><i style={{ width: `${Math.round(ups.reduce((a, u) => a + (u.st === "done" ? 100 : u.pct), 0) / ups.length)}%` }} /></span>
            <button type="button" className="ibtn" aria-label="کوچک/بزرگ"><span className={`lib-dir d-${upsOpen ? "desc" : "asc"}`}><Icon name="up" size={15} /></span></button>
            {!busyUps && <button type="button" className="ibtn" aria-label="بستن" onClick={(e) => { e.stopPropagation(); setUps([]); }}><Icon name="close" size={15} /></button>}
          </div>
          {upsOpen && (
            <ul>
              {ups.map((u) => (
                <li key={u.key} className={`st-${u.st}`}>
                  <span className="lib-up-n"><b title={u.file.name}>{u.file.name}</b>
                    <small>{u.st === "err" ? u.err : u.st === "cancel" ? "لغو شد" : u.st === "wait" ? `در صف · ${fmtSize(u.file.size)}` : u.st === "done" ? `انجام شد · ${fmtSize(u.file.size)}` : `${u.pct.toLocaleString("fa-IR")}٪ از ${fmtSize(u.file.size)}`}</small>
                  </span>
                  <span className="lib-up-bar"><i style={{ width: `${u.st === "done" ? 100 : u.pct}%` }} /></span>
                  {(u.st === "up" || u.st === "wait") && <button type="button" className="ibtn" title="لغو" onClick={() => { u.ctrl?.abort(); if (u.st === "wait") patch(u.key, { st: "cancel" }); }}><Icon name="close" size={14} /></button>}
                  {(u.st === "err" || u.st === "cancel") && <button type="button" className="ibtn" title="تلاش دوباره" onClick={() => patch(u.key, { st: "wait", pct: 0 })}><Icon name="refresh" size={14} /></button>}
                  {u.st === "done" && <span className="lib-up-ok"><Icon name="check" size={15} /></span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {toast && <div className="lib-toast" role="status">{toast}</div>}

      {/* پنجره‌ها */}
      {dlg?.t === "prompt" && <PromptDlg d={dlg} onClose={() => setDlg(null)} />}
      {dlg?.t === "delete" && (
        <Modal title="حذف" onClose={() => setDlg(null)}>
          <p>{dlg.files.length > 0 && `${dlg.files.length.toLocaleString("fa-IR")} فایل`}{dlg.files.length > 0 && dlg.folders.length > 0 && " و "}{dlg.folders.length > 0 && `${dlg.folders.length.toLocaleString("fa-IR")} پوشه (با همه محتوا)`} برای همیشه حذف شود؟</p>
          {dlg.inUse ? (
            <div className="notice warn">
              <b>{dlg.err || "برخی فایل‌ها در سایت استفاده شده‌اند:"}</b>
              <ul className="lib-inuse">{dlg.inUse.slice(0, 8).map((u) => <li key={u.id}><b>{u.name}</b> — {u.usage}</li>)}</ul>
              <small>با حذف اجباری، تصویر یا فایل در آن بخش‌ها نمایش داده نمی‌شود.</small>
            </div>
          ) : dlg.err ? <div className="notice bad">{dlg.err}</div> : null}
          <div className="lib-dlg-btns">
            <button type="button" className="btn" onClick={() => setDlg(null)}>انصراف</button>
            {dlg.inUse ? <button type="button" className="btn danger" onClick={() => doDelete(true)}>حذف اجباری</button>
              : <button type="button" className="btn danger" onClick={() => doDelete(false)} autoFocus><Icon name="trash" size={16} />حذف</button>}
          </div>
        </Modal>
      )}
      {dlg?.t === "move" && (
        <MoveDlg tree={tree} exclude={dlg.folders} mode={dlg.mode} current={folder} onClose={() => setDlg(null)}
          onOK={async (t) => { const ok = await transfer(dlg.mode, t, { files: dlg.files, folders: dlg.folders }); if (ok) setDlg(null); }} />
      )}
    </div>
  );
}

// ---------- پنل جزئیات فایل ----------
function Details({ f, pick, sheet, onClose, onCopy, onDownload, onDelete, onGo, onRenamed, onWebp, webpBusy }: {
  f: LibFile; pick: boolean; sheet: boolean; onClose: () => void; onCopy: (f: LibFile) => void; onDownload: (f: LibFile) => void;
  onDelete: (f: LibFile) => void; onGo: (id: number | null) => void; onRenamed: (f: LibFile) => void; onWebp: (f: LibFile) => void; webpBusy: boolean;
}) {
  const [info, setInfo] = useState<{ file: LibFile; usage: Use[] } | null>(null);
  const [name, setName] = useState(f.name);
  const [msg, setMsg] = useState("");
  const [alt, setAlt] = useState(f.alt ?? "");
  const [ttl, setTtl] = useState(f.title ?? "");
  const [mmsg, setMmsg] = useState("");
  useEffect(() => { setName(f.name); setAlt(f.alt ?? ""); setTtl(f.title ?? ""); setMmsg(""); }, [f.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const vis = f.kind === "image" || f.kind === "video";
  async function saveMeta(k: "alt" | "title", v: string) {
    const val = v.trim();
    if (val === ((k === "alt" ? f.alt : f.title) ?? "")) return;
    const r = await api("PUT", `/files/${f.id}`, { [k]: val });
    if (r.status === 200) { onRenamed(r.data); setMmsg("ذخیره شد"); setTimeout(() => setMmsg(""), 1500); }
    else { setMmsg(r.data?.error || "ناموفق"); if (k === "alt") setAlt(f.alt ?? ""); else setTtl(f.title ?? ""); }
  }
  useEffect(() => { api("GET", `/files/${f.id}`).then((r) => r.status === 200 && setInfo(r.data)); }, [f.id]);
  async function save() {
    const v = name.trim();
    if (!v || v === f.name) { setName(f.name); return; }
    const r = await api("PUT", `/files/${f.id}`, { name: v });
    if (r.status === 200) { onRenamed(r.data); setName(r.data.name); setMsg("ذخیره شد"); setTimeout(() => setMsg(""), 1500); }
    else { setMsg(r.data?.error || "ناموفق"); setName(f.name); }
  }
  const rows: [string, ReactNode][] = [
    ["نوع", `${KIND_FA[f.kind]} (${f.ext.slice(1).toUpperCase()})`],
    ["حجم", fmtSize(f.size)],
    ...(f.width ? [["ابعاد", `${f.width.toLocaleString("fa-IR")} × ${f.height?.toLocaleString("fa-IR")} پیکسل`] as [string, ReactNode]] : []),
    ...(f.duration_sec ? [["مدت", fmtDur(f.duration_sec)] as [string, ReactNode]] : []),
    ["پوشه", f.folder_id ? <button type="button" className="lnk" onClick={() => onGo(f.folder_id)}>{f.folder || "پوشه"}</button> : "همه رسانه‌ها"],
    ["بارگذاری", fmtDateTime(f.created_at)],
    ...(f.uploader ? [["توسط", f.uploader] as [string, ReactNode]] : []),
    ["دسترسی", f.public ? "عمومی (نشانی مستقیم دارد)" : <span className="lib-priv"><Icon name="lock" size={13} />خصوصی؛ فقط مدیران</span>],
  ];
  return (
    <aside className={`lib-info${sheet ? " sheet" : ""}`} onClick={(e) => e.stopPropagation()}>
      <div className="lib-info-h"><b>جزئیات فایل</b><button type="button" className="ibtn lib-sheet-x" onClick={onClose} aria-label="بستن"><Icon name="close" size={17} /></button></div>
      <div className={`lib-pv k-${f.kind}`}>
        {f.kind === "image" ? <img src={f.url || rawURL(f, true)} alt={alt || ""} title={ttl || undefined} />
          : f.kind === "video" ? <video src={rawURL(f, true)} controls preload="metadata" poster={f.has_thumb ? thumbURL(f) : undefined} title={ttl || undefined} aria-label={alt || undefined} />
          : f.kind === "audio" ? <div className="lib-pv-a">{f.has_thumb ? <img src={thumbURL(f)} alt="" /> : <Icon name="audio" size={44} />}<audio src={rawURL(f, true)} controls preload="none" /></div>
          : <Icon name={KIND_ICON[f.kind]} size={54} />}
      </div>
      {pick ? <b className="lib-info-n">{fileLabel(f)}</b> : (
        <label className="lib-rn">
          <span>نام {msg && <em>{msg}</em>}</span>
          <div><input value={name} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setName(f.name); e.stopPropagation(); }} /><i>{f.ext}</i></div>
        </label>
      )}
      {!pick && vis && (
        <div className="lib-meta">
          {mmsg && <em className="lib-meta-msg" role="status">{mmsg}</em>}
          <label className="lib-rn">
            <span>عنوان <small>(ویژگی alt)</small></span>
            <div><input value={alt} maxLength={250} placeholder={f.kind === "image" ? "توصیف کوتاه تصویر برای موتورهای جست‌وجو و صفحه‌خوان" : "توصیف کوتاه ویدیو"} onChange={(e) => setAlt(e.target.value)} onBlur={() => saveMeta("alt", alt)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setAlt(f.alt ?? ""); e.stopPropagation(); }} /></div>
          </label>
          <label className="lib-rn">
            <span>راهنما <small>(ویژگی title)</small></span>
            <div><input value={ttl} maxLength={250} placeholder="متنی که با نگه‌داشتن نشانگر روی تصویر دیده می‌شود" onChange={(e) => setTtl(e.target.value)} onBlur={() => saveMeta("title", ttl)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setTtl(f.title ?? ""); e.stopPropagation(); }} /></div>
          </label>
        </div>
      )}
      {pick && vis && (f.alt || f.title) && <dl className="lib-dl">{f.alt && <div><dt>عنوان</dt><dd>{f.alt}</dd></div>}{f.title && <div><dt>راهنما</dt><dd>{f.title}</dd></div>}</dl>}
      <dl className="lib-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!pick && f.kind === "image" && (f.ext === ".webp" ? (
        <div className="lib-webp ok"><Icon name="check" size={16} /><span><b>WebP</b>این تصویر با فرمت سبک WebP ذخیره شده است</span></div>
      ) : webpable(f) ? (
        <button type="button" className="lib-webp" disabled={webpBusy} onClick={() => onWebp(f)}>
          <span className="lib-webp-ic">{webpBusy ? <span className="lib-spin" /> : <Icon name="refresh" size={17} />}</span>
          <span><b>{webpBusy ? "در حال تبدیل…" : "تبدیل به WebP"}</b>حجم کمتر با همان کیفیت؛ نشانی در همه جای سایت خودکار به‌روز و فایل اصلی حذف می‌شود</span>
        </button>
      ) : null)}
      {!pick && (
        <div className="lib-info-btns">
          <button type="button" className="btn" onClick={() => onDownload(f)}><Icon name="dl" size={16} />دانلود</button>
          <button type="button" className="btn" onClick={() => onCopy(f)}><Icon name="link" size={16} />کپی نشانی</button>
          {!f.locked && <button type="button" className="btn danger" onClick={() => onDelete(f)}><Icon name="trash" size={16} />حذف</button>}
        </div>
      )}
      <div className="lib-use">
        <b>استفاده‌شده در</b>
        {!info ? <small>…</small> : info.usage.length ? <ul>{info.usage.map((u, i) => <li key={i}><span>{u.label}</span>{u.title}</li>)}</ul> : <small>هنوز در جایی استفاده نشده است.</small>}
      </div>
    </aside>
  );
}

// ---------- پنجره‌های کمکی ----------
export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={`lib-dlg${wide ? " wide" : ""}`} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }} onKeyDown={(e) => e.stopPropagation()}>
      <div className="lib-dlg-in">
        <div className="lib-dlg-h"><b>{title}</b><button type="button" className="ibtn" onClick={onClose} aria-label="بستن"><Icon name="close" size={18} /></button></div>
        {children}
      </div>
    </dialog>
  );
}

function PromptDlg({ d, onClose }: { d: Extract<Dlg, { t: "prompt" }>; onClose: () => void }) {
  const [v, setV] = useState(d.value);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function ok(e: React.FormEvent) {
    e.preventDefault();
    if (!v.trim()) return;
    setBusy(true);
    const r = await d.run(v.trim());
    setBusy(false);
    if (r) setErr(r); else onClose();
  }
  return (
    <Modal title={d.title} onClose={onClose}>
      <form onSubmit={ok}>
        <label className="fld"><span>{d.label}</span><input autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} maxLength={120} /></label>
        {err && <div className="notice bad">{err}</div>}
        <div className="lib-dlg-btns">
          <button type="button" className="btn" onClick={onClose}>انصراف</button>
          <button type="submit" className="btn pri" disabled={busy || !v.trim()}>{d.ok}</button>
        </div>
      </form>
    </Modal>
  );
}

function MoveDlg({ tree, exclude, mode, current, onClose, onOK }: { tree: TreeNode[]; exclude: number[]; mode: "move" | "copy"; current: number | null; onClose: () => void; onOK: (t: number | null) => void }) {
  const [t, setT] = useState<number | null>(current);
  const [busy, setBusy] = useState(false);
  // پوشه‌های انتخاب‌شده و زیرپوشه‌هایشان مقصد نمی‌شوند
  const banned = useMemo(() => {
    const b = new Set(exclude);
    let grew = true;
    while (grew) { grew = false; tree.forEach((n) => { if (n.parent_id && b.has(n.parent_id) && !b.has(n.id)) { b.add(n.id); grew = true; } }); }
    return b;
  }, [tree, exclude]);
  const [mq, setMq] = useState("");
  const hits = useMemo(() => findFolders(tree, mq), [tree, mq]);
  const rows = (parent: number | null, depth: number): ReactNode[] =>
    tree.filter((n) => (n.parent_id ?? null) === parent).flatMap((n) => [
      <button type="button" key={n.id} disabled={banned.has(n.id)} className={`lib-mv${t === n.id ? " on" : ""}`} style={{ paddingInlineStart: 12 + depth * 18 }} onClick={() => setT(n.id)}>
        <Icon name="folder" size={17} />{n.name}
      </button>,
      ...rows(n.id, depth + 1),
    ]);
  return (
    <Modal title={mode === "move" ? "انتقال به پوشه" : "کپی در پوشه"} onClose={onClose}>
      <FolderFind value={mq} onChange={setMq} autoFocus={tree.length > 8} onEnter={() => { const h = hits.find((x) => !banned.has(x.node.id)); if (h) setT(h.node.id); }} />
      <div className="lib-mvlist">
        {mq.trim() ? (hits.length === 0 ? <p className="lib-fnone">پوشه‌ای با این نام پیدا نشد.</p> : hits.map(({ node: n, path }) => (
          <button type="button" key={n.id} disabled={banned.has(n.id)} className={`lib-mv lib-fhit${t === n.id ? " on" : ""}`} onClick={() => setT(n.id)} onDoubleClick={async () => { if (banned.has(n.id)) return; setBusy(true); await onOK(n.id); setBusy(false); }}>
            <Icon name="folder" size={17} />
            <span className="lib-fhit-t"><b><Hl text={n.name} q={mq} /></b>{path.length > 1 && <small>{path.slice(0, -1).join(" / ")}</small>}</span>
          </button>
        ))) : (<>
          <button type="button" className={`lib-mv${t === null ? " on" : ""}`} onClick={() => setT(null)}><Icon name="image" size={17} />همه رسانه‌ها (ریشه)</button>
          {rows(null, 1)}
        </>)}
      </div>
      <p className="lib-mvto">مقصد: <b>{t === null ? "همه رسانه‌ها (ریشه)" : (tree.find((n) => n.id === t) ? folderPathStr(tree, t) : "—")}</b></p>
      <div className="lib-dlg-btns">
        <button type="button" className="btn" onClick={onClose}>انصراف</button>
        <button type="button" className="btn pri" disabled={busy} onClick={async () => { setBusy(true); await onOK(t); setBusy(false); }}>{mode === "move" ? "انتقال" : "کپی"}</button>
      </div>
    </Modal>
  );
}
