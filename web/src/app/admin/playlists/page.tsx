"use client";

// ساخت و چیدن لیست‌های پخشی که در صفحه اصلی سایت دیده می‌شوند
import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { aDel, aGet, aPost, aPut, STATUS_FA } from "@/lib/admin";
import { Badge, Field, Notice, Section } from "@/components/admin/ui";
import CoverPicker from "@/components/admin/CoverPicker";
import SortList from "@/components/SortList";
import { ListArt } from "@/components/ListCard";
import Icon from "@/components/Icon";
import DataTable from "@/components/admin/DataTable";
import FormDrawer from "@/components/admin/FormDrawer";
import { fmtDur } from "@/lib/format";
import { foldFa } from "@/lib/fold";

type Row = { id: number; title: string; cover_url: string; cover_style: string; covers: string[] | null; published: boolean; count: number };
type Item = { id: number; slug: string; title: string; kind: "audio" | "video"; status: string; cover_url?: string; artist?: string; duration_sec?: number };
type List = { id: number; title: string; description: string; cover_url: string; cover_style: string; published: boolean; items: Item[] };
const fa = (n: number) => Number(n).toLocaleString("fa-IR");

function Line({ m }: { m: Item }) {
  return (
    <div className="pl-row">
      <div className="pl-thumb g3" style={m.cover_url ? { backgroundImage: `url(${m.cover_url})` } : undefined} />
      <div className="pl-info">
        <b>{m.title}</b>
        <small>{[m.artist, m.kind === "video" ? "ویدئو" : "صوت", m.duration_sec ? fmtDur(Number(m.duration_sec)) : ""].filter(Boolean).join(" · ")} {m.status !== "published" && <Badge status={m.status}>{STATUS_FA[m.status] ?? m.status}</Badge>}</small>
      </div>
    </div>
  );
}

function Editor({ id, onBack }: { id: number; onBack: () => void }) {
  const [l, setL] = useState<List | null>(null);
  const [msg, setMsg] = useState({ t: "", ok: true });
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [found, setFound] = useState<Item[]>([]);
  const [inq, setInq] = useState("");
  const [pick, setPick] = useState(false);

  useEffect(() => { aGet<List>(`/playlists/${id}`).then((d) => d && setL(d)); }, [id]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      aGet<Item[]>(`/media?q=${encodeURIComponent(q.trim())}&kind=${kind}`).then((d) => live && setFound((d ?? []).map((x) => ({ ...x, id: Number(x.id) }))));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, kind]);

  if (!l) return <p className="muted">در حال بارگذاری…</p>;
  const items = l.items.map((x) => ({ ...x, id: Number(x.id) }));
  const have = new Set(items.map((x) => x.id));
  const add = found.filter((x) => !have.has(x.id));
  const k = foldFa(inq);
  const covers = l.items.filter((x) => x.status === "published" && x.cover_url).map((x) => x.cover_url as string).slice(0, 4);
  const shown = k ? l.items.filter((x) => foldFa(`${x.title} ${x.artist ?? ""}`).includes(k)) : l.items;

  const say = (ok: boolean, t: string) => setMsg({ ok, t: ok ? t : "ذخیره ناموفق بود؛ دوباره تلاش کنید." });
  // هر تغییر در آثار همان لحظه ذخیره می‌شود
  const setItems = async (next: Item[]) => {
    setL((cur) => (cur ? { ...cur, items: next } : cur));
    say(!!(await aPut(`/playlists/${id}/items`, { media_ids: next.map((x) => Number(x.id)) })), "فهرست آثار ذخیره شد.");
  };
  const saveInfo = async (patch: Partial<List> = {}) => {
    const n = { ...l, ...patch };
    setL(n);
    say(!!(await aPut(`/playlists/${id}`, { title: n.title, description: n.description, cover_url: n.cover_url, published: n.published })),
      patch.published === true ? "منتشر شد و در صفحه اصلی دیده می‌شود." : patch.published === false ? "از سایت برداشته شد." : "ذخیره شد.");
  };

  return (
    <>
      <Section title={l.title} actions={<Badge status={l.published ? "published" : "draft"}>{l.published ? "منتشرشده" : "پیش‌نویس"}</Badge>}>
        <div className="row-btns">
          <button className="btn" onClick={onBack}>‹ همه لیست‌ها</button>
          <button className={`btn ${l.published ? "" : "pri"}`} disabled={!l.published && !items.length} onClick={() => saveInfo({ published: !l.published })}>{l.published ? "لغو انتشار" : "انتشار در سایت"}</button>
          {l.published && <Link className="btn" href={`/playlists/${id}`} target="_blank">مشاهده در سایت</Link>}
          <button className="btn danger" onClick={async () => { if (confirm("این لیست پخش حذف شود؟ خود آثار حذف نمی‌شوند.")) { await aDel(`/playlists/${id}`); onBack(); } }}>حذف لیست</button>
        </div>
        <Notice msg={msg.t} ok={msg.ok} />
        <div className="grid2">
          <Field label="عنوان لیست"><input value={l.title} onChange={(e) => setL({ ...l, title: e.target.value })} /></Field>
          <Field label="توضیح کوتاه"><textarea rows={2} value={l.description} onChange={(e) => setL({ ...l, description: e.target.value })} /></Field>
        </div>
        <div className="pl-cv-now">
          <div className="pl-mini big"><ListArt cover={l.cover_url} covers={covers} id={id} style={l.cover_style} title={l.title} /></div>
          <button type="button" className="btn" onClick={() => setPick(true)}>تغییر کاور</button>
        </div>
        {pick && <CoverPicker id={id} title={l.title} cover={l.cover_url} style={l.cover_style} covers={covers} onClose={() => setPick(false)}
          onSaved={(cover_url, cover_style) => setL((cur) => (cur ? { ...cur, cover_url, cover_style } : cur))} />}
        <div><button className="btn pri" disabled={!l.title.trim()} onClick={() => saveInfo()}>ذخیره مشخصات</button></div>
      </Section>

      <div className="pl-edit">
        <Section title={`آثار لیست (${fa(items.length)})`}>
          {items.length > 3 && <input type="search" value={inq} onChange={(e) => setInq(e.target.value)} placeholder="جست‌وجو در این لیست…" aria-label="جست‌وجو در این لیست" />}
          {!items.length && <p className="muted">از فهرست «افزودن اثر» آثار را اضافه کنید.</p>}
          {!!k && <p className="muted">هنگام جست‌وجو جابه‌جایی غیرفعال است.</p>}
          <SortList items={shown} idOf={(x) => Number(x.id)} disabled={!!k} onReorder={setItems} render={(x) => <Line m={x} />}
            extra={(x) => <button type="button" className="del" aria-label="حذف از لیست" title="حذف از لیست" onClick={() => setItems(l.items.filter((y) => y.id !== x.id))}><Icon name="trash" size={16} /></button>} />
        </Section>
        <Section title="افزودن اثر">
          <div className="inline">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="عنوان اثر…" aria-label="جست‌وجوی اثر" />
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع"><option value="">همه</option><option value="audio">صوت</option><option value="video">ویدئو</option></select>
          </div>
          {add.length > 1 && <div><button className="btn" onClick={() => setItems([...l.items, ...add])}>افزودن همه {fa(add.length)} مورد</button></div>}
          <ul className="pl-found">
            {add.map((m) => (
              <li key={m.id}>
                <Line m={m} />
                <button type="button" className="btn" aria-label={`افزودن ${m.title}`} onClick={() => setItems([...l.items, m])}><Icon name="plus" size={16} /></button>
              </li>
            ))}
          </ul>
          {!add.length && <p className="muted">موردی برای افزودن نیست.</p>}
        </Section>
      </div>
    </>
  );
}

export default function AdminPlaylists() {
  return <Suspense fallback={null}><Playlists /></Suspense>;
}

// لیست در حال ویرایش در نشانی صفحه (?id=) نگه داشته می‌شود؛ پس کلیک روی «لیست‌های پخش» در منو
// (نشانی بدون id) همیشه به فهرست لیست‌ها و کادر افزودن برمی‌گردد و دکمه بازگشت مرورگر هم کار می‌کند.
function Playlists() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const idq = Number(sp.get("id"));
  const open = Number.isFinite(idq) && idq > 0 ? idq : null;
  const setOpen = (id: number | null) => router.push(id ? `${path}?id=${id}` : path, { scroll: true });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [title, setTitle] = useState("");
  const [msg, setMsg] = useState("");
  const [picking, setPicking] = useState<Row | null>(null);
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<"table" | "order">("table");
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState<number | null>(null);

  const load = useCallback(() => { aGet<Row[]>("/playlists").then((d) => setRows((d ?? []).map((x) => ({ ...x, id: Number(x.id) })))); setReload((n) => n + 1); }, []);
  useEffect(() => { load(); }, [load]);
  // با بستن ویرایشگر (از هر راهی: دکمه، منو یا بازگشت مرورگر) فهرست تازه می‌شود و کشوها بسته می‌مانند
  const [was, setWas] = useState<number | null>(null);
  useEffect(() => {
    if (was !== null && open === null) { load(); setAdding(false); setPicking(null); }
    setWas(open);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open !== null) return <Editor key={open} id={open} onBack={() => setOpen(null)} />;

  return (
    <>
      <FormDrawer open={adding} onOpen={() => setAdding(true)} onClose={() => setAdding(false)} title="لیست پخش جدید" addLabel="ساخت لیست پخش"
        hint="بعد از ساخت، صفحه ویرایش لیست باز می‌شود تا آثار و کاور را انتخاب کنید.">
        <form className="inline" onSubmit={async (e) => {
          e.preventDefault();
          const r = await aPost<{ id: number }>("/playlists", { title, description: "", cover_url: "", published: false });
          if (r?.id) { setTitle(""); setAdding(false); setOpen(r.id); } else setMsg("ساخت لیست ناموفق بود.");
        }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً: گلچین شب‌های قدر" aria-label="عنوان لیست" required />
          <button className="btn pri" disabled={!title.trim()}>ساخت لیست</button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>انصراف</button>
        </form>
        <Notice msg={msg} ok={false} />
      </FormDrawer>
      <Section title={`لیست‌های ساخته‌شده${total !== null ? ` (${fa(total)})` : ""}`} actions={
        <div className="seg" role="tablist" aria-label="نمایش">
          <button role="tab" aria-selected={view === "table"} className={view === "table" ? "on" : ""} onClick={() => setView("table")}><Icon name="rows" size={15} />فهرست</button>
          <button role="tab" aria-selected={view === "order"} className={view === "order" ? "on" : ""} onClick={() => setView("order")}><Icon name="sort" size={15} />ترتیب صفحه اصلی</button>
        </div>}>
        {view === "table" ? (
          <DataTable t="playlists" reload={reload} onTotal={setTotal} hide={["id"]} searchHint="جست‌وجو در عنوان یا توضیح…" empty="هنوز لیستی ساخته نشده است."
            thumb={(x) => <div className="pl-mini dt-pl"><ListArt cover={x.cover_url} covers={x.covers} id={Number(x.id)} style={x.cover_style} title={x.title} /></div>}
            render={{
              title: (x) => <button type="button" className="dt-title dt-link" onClick={() => setOpen(Number(x.id))}>{x.title}{x.description && <small>{x.description}</small>}</button>,
              published: (x) => <Badge status={x.published ? "published" : "draft"}>{x.published ? "منتشرشده" : "پیش‌نویس"}</Badge>,
            }}
            actions={(x) => <>
              <button className="btn sm" onClick={() => setOpen(Number(x.id))}>ویرایش</button>
              <button className="btn sm" onClick={() => setPicking({ id: Number(x.id), title: x.title, cover_url: x.cover_url, cover_style: x.cover_style, covers: x.covers, published: x.published, count: x.count })}>کاور</button>
              {x.published && <Link className="btn sm ib-sq" href={`/playlists/${x.id}`} target="_blank" title="مشاهده در سایت" aria-label="مشاهده در سایت"><Icon name="eye" size={14} /></Link>}
            </>} />
        ) : (
          <>
            <p className="muted">ترتیب این فهرست همان ترتیب نمایش در صفحه اصلی است؛ با کشیدن دستگیره تغییرش دهید.</p>
            {!rows && <p className="muted">در حال بارگذاری…</p>}
            {rows && !rows.length && <p className="muted">هنوز لیستی ساخته نشده است.</p>}
            <SortList items={rows ?? []} idOf={(x) => x.id} onReorder={(next) => { setRows(next); aPut("/playlists/order", { ids: next.map((x) => x.id) }).then(() => setReload((n) => n + 1)); }}
              render={(x) => (
                <button type="button" className="pl-row pl-pick" onClick={() => setOpen(x.id)}>
                  <div className="pl-mini"><ListArt cover={x.cover_url} covers={x.covers} id={x.id} style={x.cover_style} title={x.title} /></div>
                  <div className="pl-info"><b>{x.title}</b><small>{fa(x.count)} اثر · {x.published ? "منتشرشده" : "پیش‌نویس"}</small></div>
                </button>
              )}
              extra={(x) => (<>
                <button type="button" className="btn" onClick={() => setPicking(x)}>تغییر کاور</button>
                <button type="button" className="btn" onClick={() => setOpen(x.id)}>ویرایش</button>
              </>)} />
          </>
        )}
        {picking && <CoverPicker id={picking.id} title={picking.title} cover={picking.cover_url} style={picking.cover_style} covers={picking.covers} onClose={() => setPicking(null)}
          onSaved={(cover_url, cover_style) => { setRows((cur) => (cur ?? []).map((r) => (r.id === picking.id ? { ...r, cover_url, cover_style } : r))); setReload((n) => n + 1); }} />}
      </Section>
    </>
  );
}
