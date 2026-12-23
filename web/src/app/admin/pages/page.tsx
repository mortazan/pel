"use client";

import { useCallback, useEffect, useState } from "react";
import { aGet, aPost, aPut, upload, uploadError } from "@/lib/admin";
import { LibraryButton } from "@/components/admin/library/Picker";
import { Notice, Section } from "@/components/admin/ui";
import type { PageItem } from "@/components/PageGrid";

const PAGES = [["madahan", "مداحان"], ["sokhanranan", "سخنرانان"], ["poets", "شاعران"], ["events", "مناسبت‌ها"], ["styles", "سبک‌ها"], ["heyat-ha", "هیئت‌ها"]];

type Path = number[];
// فهرست هم‌سطحِ موردِ path را با تابع fn تغییر می‌دهد
function editAt(items: PageItem[], path: Path, fn: (list: PageItem[], i: number) => PageItem[]): PageItem[] {
  const [i, ...rest] = path;
  if (!rest.length) return fn(items, i);
  return items.map((x, k) => (k === i ? { ...x, children: editAt(x.children ?? [], rest, fn) } : x));
}

export default function AdminPages() {
  const [page, setPage] = useState("madahan");
  const [items, setItems] = useState<PageItem[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean }>({ t: "", ok: true });

  const load = useCallback(async (p: string) => {
    setItems(null); setDirty(false);
    const d = await aGet<{ items: PageItem[] }>(`/pages/${p}`);
    if (d) setItems(d.items); else setMsg({ t: "خواندن برگه ناموفق بود.", ok: false });
  }, []);
  useEffect(() => { setMsg({ t: "", ok: true }); load(page); }, [page, load]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const change = (path: Path, fn: (list: PageItem[], i: number) => PageItem[]) => { setItems((l) => editAt(l ?? [], path, fn)); setDirty(true); };
  const patch = (path: Path, v: Partial<PageItem>) => change(path, (l, i) => l.map((x, k) => (k === i ? { ...x, ...v } : x)));
  const move = (path: Path, to: (i: number) => number) => change(path, (l, i) => {
    const j = Math.max(0, Math.min(l.length - 1, to(i)));
    const n = [...l]; const [x] = n.splice(i, 1); n.splice(j, 0, x); return n;
  });

  async function save() {
    const r = await aPut(`/pages/${page}`, { items });
    setMsg(r ? { t: "برگه ذخیره شد. در سایت قابل دیدن است.", ok: true } : { t: "ذخیره ناموفق بود. همه موردها باید عنوان و لینک (شروع با / یا http) داشته باشند.", ok: false });
    if (r) setDirty(false);
  }
  async function photo(path: Path, f?: File) {
    if (!f) return;
    const fd = new FormData(); fd.set("file", f);
    const r = await upload("/pages/upload", fd, () => {});
    if (r.status === 200) patch(path, { image_url: r.data.url });
    else setMsg({ t: uploadError(r, "آپلود عکس ناموفق بود."), ok: false });
  }

  async function importOld() {
    if (!confirm("مداحان، سخنرانان، شاعران، هیئت‌ها، سبک‌ها و مناسبت‌های سایت قدیم اضافه شوند؟ موردهای موجود تغییر نمی‌کنند.")) return;
    setMsg({ t: "در حال ورود فهرست…", ok: true });
    const r = await aPost<{ created: number }>("/import-old");
    setMsg(r ? { t: `${r.created.toLocaleString("fa-IR")} مورد تازه اضافه شد.`, ok: true } : { t: "ورود فهرست ناموفق بود.", ok: false });
    if (r) load(page);
  }

  const row = (x: PageItem, path: Path, total: number): React.ReactNode => {
    const i = path[path.length - 1];
    return (
      <div key={x.ref || path.join("-")}>
        <div className={`pg-ed ${path.length > 1 ? "child" : ""} ${x.hidden ? "off" : ""}`}>
          {x.image_url ? <img src={x.image_url} alt="" /> : <span className="ph" />}
          <input type="number" min={1} max={total} style={{ width: 64 }} aria-label={`جایگاه ${x.title}`} defaultValue={i + 1} key={`pos-${i}`}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={(e) => { const v = +e.target.value - 1; if (v >= 0 && v !== i) move(path, () => v); }} />
          <button className="btn" disabled={i === 0} aria-label="بالاتر" onClick={() => move(path, (k) => k - 1)}>↑</button>
          <button className="btn" disabled={i === total - 1} aria-label="پایین‌تر" onClick={() => move(path, (k) => k + 1)}>↓</button>
          <input type="text" aria-label="عنوان" value={x.title} onChange={(e) => patch(path, { title: e.target.value })} />
          <input type="text" dir="ltr" aria-label="لینک" placeholder="/..." value={x.href} onChange={(e) => patch(path, { href: e.target.value })} />
          <LibraryButton accept={["image"]} label="رسانه" onPick={(f) => f[0]?.url && patch(path, { image_url: f[0].url })} />
          <label className="btn">آپلود عکس<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { photo(path, e.target.files?.[0]); e.target.value = ""; }} /></label>
          <label className="chk"><input type="checkbox" checked={!!x.hidden} onChange={(e) => patch(path, { hidden: e.target.checked })} /> پنهان</label>
          <button className="btn danger" title="حذف چینش این مورد؛ اگر از داده سایت آمده باشد دوباره به انتها اضافه می‌شود" onClick={() => change(path, (l, k) => l.filter((_, j) => j !== k))}>حذف</button>
        </div>
        {x.children?.map((c, k) => row(c, [...path, k], x.children!.length))}
      </div>
    );
  };

  return (
    <Section title="برگه‌ها (چینش)" actions={<button className="btn" disabled={dirty} onClick={importOld}>ورود فهرست سایت قدیم</button>}>
      <div className="chips">
        {PAGES.map(([k, l]) => <button key={k} className={`chip ${page === k ? "on" : ""}`} onClick={() => { if (!dirty || confirm("تغییرات ذخیره‌نشده از بین برود؟")) setPage(k); }}>{l}</button>)}
      </div>
      <p className="muted">موردها خودکار از داده‌های سایت می‌آیند. ترتیب (دکمه‌ها یا عدد جایگاه و Enter)، عنوان، عکس و لینک را تغییر دهید و «ذخیره برگه» را بزنید. برای پنهان‌کردن یک مورد «پنهان» را بزنید. <a href={`/${page}`} target="_blank" style={{ textDecoration: "underline" }}>مشاهده برگه</a></p>
      <Notice msg={msg.t} ok={msg.ok} />
      <div className="row-btns">
        <button className="btn pri" disabled={!items || !dirty} onClick={save}>ذخیره برگه</button>
        <button className="btn" onClick={() => { setItems((l) => [{ title: "مورد تازه", image_url: "", href: "/" }, ...(l ?? [])]); setDirty(true); }}>افزودن مورد دلخواه</button>
      </div>
      {items === null ? <p className="muted">در حال بارگذاری…</p> : items.length === 0 ? <p className="muted">هنوز موردی نیست.</p> : items.map((x, i) => row(x, [i], items.length))}
    </Section>
  );
}
