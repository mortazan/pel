"use client";

import { useSyncExternalStore } from "react";
import { isAuthed } from "@/lib/client";

// صف تماشا (ویدئو و ریلز): فهرست آثاری که کاربر برای دیدن پشت‌سرهم گذاشته؛ روی همین دستگاه ذخیره می‌شود.
export type WQItem = { k: "v" | "r"; id: number; slug: string; title: string; cover?: string; artist?: string };
const KEY = "p3_wq";
const MAX = 100;
const EMPTY: WQItem[] = [];

export const keyOf = (it: Pick<WQItem, "k" | "id">) => `${it.k}:${it.id}`;
export const hrefOf = (it: WQItem) => (it.k === "v" ? `/m/${it.slug}?autoplay=1` : `/reels/${it.slug}?q=1`);

const parse = (raw: string | null): WQItem[] => {
  try {
    const a = JSON.parse(raw ?? "[]");
    return Array.isArray(a) ? a.filter((x) => x && (x.k === "v" || x.k === "r") && Number(x.id) > 0 && typeof x.slug === "string").slice(0, MAX) : EMPTY;
  } catch { return EMPTY; }
};

let items: WQItem[] = typeof window === "undefined" ? EMPTY : parse(localStorage.getItem(KEY));
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const BASE_KEY = "p3_wq_base"; // آخرین فهرست همگام‌شده با سرور
const REV_KEY = "p3_wq_rev";
let base: WQItem[] = typeof window === "undefined" ? EMPTY : parse(localStorage.getItem(BASE_KEY));
let rev = typeof window === "undefined" ? 0 : Number(localStorage.getItem(REV_KEY) || 0) || 0;
let wasAuthed = false;
let syncing = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;

const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {} };
const persistBase = () => { try { localStorage.setItem(BASE_KEY, JSON.stringify(base)); localStorage.setItem(REV_KEY, String(rev)); } catch {} };
const save = (next: WQItem[]) => {
  items = next.length ? next : EMPTY;
  persist();
  emit();
  schedule();
};

// ادغام سه‌طرفه: حذف‌های محلی + افزوده‌های محلی روی نسخه سرور (ترتیب از سرور)
export function merge3(b: WQItem[], local: WQItem[], server: WQItem[]): WQItem[] {
  const bk = new Set(b.map(keyOf)), lk = new Set(local.map(keyOf));
  const removed = new Set([...bk].filter((k) => !lk.has(k)));
  const out = server.filter((x) => !removed.has(keyOf(x)));
  const have = new Set(out.map(keyOf));
  for (const x of local) {
    const k = keyOf(x);
    if (!bk.has(k) && !have.has(k)) { out.push(x); have.add(k); }
  }
  return out.slice(0, MAX);
}
const sig = (a: WQItem[]) => a.map(keyOf).join("|");

const H = { "X-Requested-With": "plan3" };
async function api(method: "GET" | "PUT", body?: unknown): Promise<{ status: number; data: { items?: unknown; rev?: number } | null }> {
  try {
    const r = await fetch("/api/me/watch-queue", {
      method, credentials: "same-origin", cache: "no-store",
      headers: body ? { ...H, "Content-Type": "application/json" } : H,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await r.json(); } catch {}
    return { status: r.status, data };
  } catch { return { status: 0, data: null }; }
}

function schedule(delay = 800) {
  if (typeof window === "undefined" || !isAuthed()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void syncNow(); }, delay);
}

// همگام‌سازی با حساب: خواندن وضعیت سرور، ادغام با تغییرات محلی و ذخیره در صورت نیاز
export async function syncNow(): Promise<void> {
  if (typeof window === "undefined" || !isAuthed()) return;
  if (syncing) { again = true; return; }
  syncing = true;
  try {
    let g = await api("GET");
    for (let attempt = 0; attempt < 3 && g.status === 200 && g.data; attempt++) {
      const sItems = parse(JSON.stringify(g.data.items ?? []));
      const sRev = Number(g.data.rev ?? 0);
      const local = items;
      const result = sRev === rev ? local : merge3(base, local, sItems);
      if (sig(result) === sig(sItems)) {
        // سرور از قبل همین فهرست را دارد
        base = sItems; rev = sRev; persistBase();
        if (items !== local) again = true;
        else if (sig(result) !== sig(local)) { items = result.length ? result : EMPTY; persist(); emit(); }
        break;
      }
      const put = await api("PUT", { items: result, rev: sRev });
      if (put.status === 200 && put.data) {
        base = parse(JSON.stringify(put.data.items ?? [])); rev = Number(put.data.rev ?? sRev); persistBase();
        if (items === local && sig(result) !== sig(items)) { items = result.length ? result : EMPTY; persist(); emit(); }
        else if (items !== local) again = true; // در حین همگام‌سازی تغییر کرده؛ یک دور دیگر
        break;
      }
      if (put.status === 409 && put.data) { g = { status: 200, data: put.data }; continue; }
      break;
    }
  } finally {
    syncing = false;
    if (again) { again = false; schedule(300); }
  }
}

if (typeof window !== "undefined") {
  // همگام‌سازی بین تب‌ها
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) { items = parse(e.newValue); emit(); }
    else if (e.key === BASE_KEY) base = parse(e.newValue);
    else if (e.key === REV_KEY) rev = Number(e.newValue || 0) || 0;
  });
  // ورود: همگام‌سازی با حساب؛ خروج: پاک‌سازی صف محلی (دستگاه مشترک)
  window.addEventListener("p3-auth", () => {
    const a = isAuthed();
    if (a && !wasAuthed) { wasAuthed = true; void syncNow(); }
    else if (!a && wasAuthed) {
      wasAuthed = false;
      items = EMPTY; base = EMPTY; rev = 0;
      try { localStorage.removeItem(KEY); localStorage.removeItem(BASE_KEY); localStorage.removeItem(REV_KEY); } catch {}
      emit();
    }
  });
  // تغییرات دستگاه‌های دیگر: هنگام بازگشت به تب و به‌صورت دوره‌ای
  const pull = () => { if (document.visibilityState === "visible") void syncNow(); };
  document.addEventListener("visibilitychange", pull);
  window.addEventListener("focus", pull);
  window.addEventListener("online", pull);
  setInterval(pull, 90_000);
  if (isAuthed()) { wasAuthed = true; void syncNow(); }
}

export const wq = {
  get: () => items,
  has: (k: string) => items.some((x) => keyOf(x) === k),
  add(it: WQItem, first = false) {
    const rest = items.filter((x) => keyOf(x) !== keyOf(it));
    save(first ? [it, ...rest] : [...rest, it].slice(0, MAX));
  },
  addMany(list: WQItem[]): number {
    const have = new Set(items.map(keyOf));
    const fresh = list.filter((x) => !have.has(keyOf(x))).slice(0, Math.max(0, MAX - items.length));
    if (fresh.length) save([...items, ...fresh]);
    return fresh.length;
  },
  remove(k: string) { save(items.filter((x) => keyOf(x) !== k)); },
  removeMany(ks: string[]) { const s = new Set(ks); save(items.filter((x) => !s.has(keyOf(x)))); },
  move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const a = items.slice();
    [a[i], a[j]] = [a[j], a[i]];
    save(a);
  },
  clear() { save(EMPTY); },
  // اولین مورد را برمی‌دارد و از صف حذف می‌کند (هنگام رفتن به آن)
  take(): WQItem | null {
    const it = items[0];
    if (!it) return null;
    save(items.slice(1));
    return it;
  },
};

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useWatchQueue(): WQItem[] {
  return useSyncExternalStore(subscribe, () => items, () => EMPTY);
}
