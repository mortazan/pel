"use client";

import { useEffect } from "react";

// عنوان (alt) و راهنما (title) تعریف‌شده در کتابخانه رسانه را روی تصویرها و ویدیوهای سایت اعمال می‌کند.
type Meta = [string, string];
const KEY = "p3-libmeta";
const TTL = 5 * 60 * 1000;

function pathOf(u: string): string {
  if (!u) return "";
  try {
    const url = new URL(u, location.href);
    if (url.pathname.startsWith("/_next/image")) return pathOf(url.searchParams.get("url") || "");
    return decodeURIComponent(url.pathname);
  } catch { return ""; }
}
const bgURL = (el: HTMLElement) => { const m = /url\(["']?([^"')]+)["']?\)/.exec(el.style.backgroundImage || ""); return m ? m[1] : ""; };

export default function LibMeta() {
  useEffect(() => {
    let idx = new Map<string, [string, Meta][]>();
    let stop = false;
    const find = (u: string): Meta | null => {
      const p = pathOf(u); if (!p) return null;
      const base = p.slice(p.lastIndexOf("/") + 1);
      for (const [k, m] of idx.get(base) ?? []) if (p === "/" + k || p.endsWith("/" + k)) return m;
      return null;
    };
    const apply = (el: Element) => {
      if (!(el instanceof HTMLElement) || el.closest(".adm, .lib")) return;
      if (el instanceof HTMLImageElement) {
        const m = find(el.currentSrc || el.src); if (!m) return;
        if (m[0] && (!el.getAttribute("alt") || el.dataset.p3alt === "1")) { el.alt = m[0]; el.dataset.p3alt = "1"; }
        if (m[1] && !el.title) el.title = m[1];
      } else if (el instanceof HTMLVideoElement) {
        const m = find(el.currentSrc || el.src || el.poster); if (!m) return;
        if (m[1] && !el.title) el.title = m[1];
        if (m[0] && !el.getAttribute("aria-label")) el.setAttribute("aria-label", m[0]);
      } else if (el.style.backgroundImage) {
        const m = find(bgURL(el)); if (!m) return;
        if (m[1] && !el.title) el.title = m[1];
        if (m[0] && !el.getAttribute("aria-label")) { el.setAttribute("aria-label", m[0]); if (!el.getAttribute("role") && !el.textContent?.trim()) el.setAttribute("role", "img"); }
      }
    };
    const scan = (root: ParentNode) => {
      if (!idx.size) return;
      if (root instanceof Element) apply(root);
      root.querySelectorAll?.("img,video,[style*='background-image'],[style*='background:']").forEach(apply);
    };
    const build = (items: Record<string, Meta>) => {
      const m = new Map<string, [string, Meta][]>();
      for (const k in items) { const b = k.slice(k.lastIndexOf("/") + 1); const l = m.get(b); if (l) l.push([k, items[k]]); else m.set(b, [[k, items[k]]]); }
      idx = m;
    };
    (async () => {
      let items: Record<string, Meta> | null = null;
      try { const c = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (c && Date.now() - c.t < TTL) items = c.items; } catch {}
      if (!items) {
        try {
          const r = await fetch("/api/lib-meta", { credentials: "omit" });
          if (r.ok) { items = (await r.json()).items || {}; try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), items })); } catch {} }
        } catch {}
      }
      if (stop || !items || !Object.keys(items).length) return;
      build(items);
      scan(document.body);
    })();
    let queued: Set<Element> = new Set(); let raf = 0;
    const mo = new MutationObserver((ms) => {
      if (!idx.size) return;
      for (const m of ms) {
        if (m.type === "attributes") queued.add(m.target as Element);
        else m.addedNodes.forEach((n) => { if (n instanceof Element) queued.add(n); });
      }
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; const q = queued; queued = new Set(); q.forEach((e) => scan(e)); });
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "style", "poster"] });
    return () => { stop = true; mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return null;
}
