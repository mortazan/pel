"use client";

// پلی‌لیست مرتبط: پیشنهادهای خودکار + چیدمان دستی مدیر (افزودن، حذف و جابه‌جایی). هر تغییر همان لحظه ذخیره می‌شود.
// در سرور: «pin» یعنی موارد دستی با ترتیب ثابت (همیشه اول)، «hide» یعنی حذف‌شده‌ها.
import { useCallback, useEffect, useRef, useState } from "react";
import { aGet, aPut, STATUS_FA } from "@/lib/admin";
import SortList from "@/components/SortList";
import Icon from "@/components/Icon";
import { fmtDur } from "@/lib/format";
import { Badge, Notice, Section } from "./ui";

type Item = { id: number; title: string; kind: string; artist?: string; why?: string; n?: number; cover_url?: string; duration_sec?: number; status?: string };
type State = { pinned: Item[]; hidden: Item[]; auto: Item[] };
const WHY: Record<string, string> = { tags: "برچسب مشترک", artist: "همین مداح", poet: "همین شاعر", hayat: "همین هیئت", cat: "موضوع مشابه" };
const MAX_PIN = 30;
const fa = (n: number) => n.toLocaleString("fa-IR");
const num = (l?: Item[]) => (l ?? []).map((x) => ({ ...x, id: Number(x.id) }));

function Line({ m, note }: { m: Item; note?: string }) {
  return (
    <div className="pl-row">
      <div className="pl-thumb g3" style={m.cover_url ? { backgroundImage: `url("${m.cover_url}")` } : undefined} />
      <div className="pl-info">
        <b>{m.title}</b>
        <small>{[m.artist, m.kind === "video" ? "ویدئو" : "صوت", m.duration_sec ? fmtDur(Number(m.duration_sec)) : ""].filter(Boolean).join(" · ")}</small>
        {(note || (m.status && m.status !== "published")) && (
          <small>{note && <span className={`re-tag ${note === "دستی" ? "on" : ""}`}>{note}</span>} {m.status && m.status !== "published" && <Badge status={m.status}>{STATUS_FA[m.status] ?? m.status}</Badge>}</small>
        )}
      </div>
    </div>
  );
}

export default function RelatedEditor({ id, onCount }: { id: string; onCount?: (n: number) => void }) {
  const [s, setS] = useState<State | null>(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [found, setFound] = useState<Item[]>([]);
  const [msg, setMsg] = useState({ t: "", ok: true });
  // ذخیره‌ها پشت‌سرهم انجام می‌شوند تا ترتیب تغییرهای سریع به هم نخورد
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const version = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const at = version.current;
    const d = await aGet<{ pinned: Item[]; hidden: Item[]; preview: Item[] }>(`/media/${id}/related`);
    if (!d || at !== version.current) return;
    const pinned = num(d.pinned);
    const skip = new Set(pinned.map((x) => x.id));
    setS({ pinned, hidden: num(d.hidden), auto: num(d.preview).filter((x) => !skip.has(x.id)) });
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (s) onCount?.(s.pinned.length + s.hidden.length); }, [s, onCount]);

  // پیوند «ویرایش» از صفحه اثر مستقیم به همین بخش می‌آید
  const loaded = !!s;
  useEffect(() => {
    if (!loaded || window.location.hash !== "#related") return;
    const t = setTimeout(() => box.current?.scrollIntoView({ block: "start" }), 600);
    return () => clearTimeout(t);
  }, [loaded]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const d = await aGet<Item[]>(`/media?status=published&q=${encodeURIComponent(q.trim())}&kind=${kind}`);
      if (live) setFound(num(d ?? []));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, kind]);

  const save = (next: State, text: string) => {
    setS(next);
    const at = ++version.current;
    queue.current = queue.current.then(async () => {
      const ok = !!(await aPut(`/media/${id}/related`, { pinned: next.pinned.map((x) => x.id), hidden: next.hidden.map((x) => x.id) }));
      setMsg({ ok, t: ok ? text : "ذخیره ناموفق بود؛ دوباره تلاش کنید." });
      if (at === version.current) await load();
    });
  };

  if (!s) return <div ref={box} id="related"><Section title="پلی‌لیست مرتبط کنار پخش"><p className="muted">در حال بارگذاری…</p></Section></div>;

  const inPinned = new Set(s.pinned.map((x) => x.id));
  const rows = [...s.pinned, ...s.auto].slice(0, MAX_PIN);
  const shownIds = new Set(rows.map((x) => x.id));
  const add = found.filter((x) => x.id !== Number(id) && !inPinned.has(x.id));
  const full = s.pinned.length >= MAX_PIN;

  // پس از جابه‌جایی، ترتیب تا آخرین ردیف تغییرکرده دستی و ثابت می‌شود؛ بقیه خودکار می‌مانند
  const reorder = (next: Item[]) => {
    let last = -1;
    next.forEach((x, i) => { if (x.id !== rows[i]?.id) last = i; });
    if (last < 0) return;
    const pinned = next.slice(0, Math.max(last + 1, s.pinned.length));
    const set = new Set(pinned.map((x) => x.id));
    save({ pinned, hidden: s.hidden, auto: next.filter((x) => !set.has(x.id)) }, "چیدمان ذخیره شد.");
  };
  const remove = (x: Item) => save({
    pinned: s.pinned.filter((y) => y.id !== x.id),
    auto: s.auto.filter((y) => y.id !== x.id),
    hidden: [...s.hidden.filter((y) => y.id !== x.id), x],
  }, `«${x.title}» از فهرست حذف شد.`);
  const append = (items: Item[]) => {
    const take = items.slice(0, MAX_PIN - s.pinned.length);
    if (!take.length) return;
    const set = new Set(take.map((x) => x.id));
    save({
      pinned: [...s.pinned, ...take],
      auto: s.auto.filter((y) => !set.has(y.id)),
      hidden: s.hidden.filter((y) => !set.has(y.id)),
    }, take.length === 1 ? `«${take[0].title}» اضافه شد.` : `${fa(take.length)} اثر اضافه شد.`);
  };

  return (
    <div ref={box} id="related">
      <Section title={`پلی‌لیست مرتبط کنار پخش (${fa(rows.length)})`}
        actions={(s.pinned.length > 0 || s.hidden.length > 0) && <button type="button" className="btn" onClick={() => { if (confirm("همه تغییرهای دستی پاک شود و فهرست دوباره خودکار ساخته شود؟")) save({ pinned: [], hidden: [], auto: [] }, "فهرست دوباره خودکار شد."); }}>بازنشانی به پیشنهاد خودکار</button>}>
        <p className="muted">فهرست به‌طور خودکار پیشنهاد می‌شود. می‌توانید اثر اضافه یا حذف کنید و با کشیدن دستگیره یا دکمه‌ها ترتیب را بچینید. هر تغییر همان لحظه ذخیره می‌شود.</p>
        <Notice msg={msg.t} ok={msg.ok} />
        <div className="pl-edit">
          <div>
            {!rows.length && <p className="muted">فعلاً موردی نیست؛ از «افزودن اثر» اضافه کنید.</p>}
            <SortList items={rows} idOf={(x) => x.id} onReorder={reorder}
              render={(x) => <Line m={x} note={inPinned.has(x.id) ? "دستی" : `پیشنهاد${x.why && WHY[x.why] ? `: ${WHY[x.why]}` : ""}`} />}
              extra={(x) => <button type="button" className="del" aria-label={`حذف ${x.title} از فهرست`} title="حذف از فهرست" onClick={() => remove(x)}><Icon name="trash" size={16} /></button>} />
          </div>
          <div>
            <h3>افزودن اثر</h3>
            <div className="inline">
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="عنوان اثر…" aria-label="جست‌وجوی اثر برای افزودن" />
              <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع"><option value="">همه</option><option value="audio">صوت</option><option value="video">ویدئو</option></select>
            </div>
            {full && <p className="muted">حداکثر {fa(MAX_PIN)} مورد دستی ممکن است.</p>}
            {q.trim() && add.length > 1 && !full && <div><button type="button" className="btn" onClick={() => append(add)}>افزودن همه نتیجه‌ها</button></div>}
            <ul className="pl-found">
              {add.map((m) => (
                <li key={m.id}>
                  <Line m={m} note={shownIds.has(m.id) ? "در فهرست" : undefined} />
                  <button type="button" className="btn" disabled={full} aria-label={`افزودن ${m.title}`} title={shownIds.has(m.id) ? "ثابت‌کردن به‌صورت دستی" : "افزودن"} onClick={() => append([m])}><Icon name="plus" size={16} /></button>
                </li>
              ))}
            </ul>
            {!add.length && <p className="muted">موردی برای افزودن نیست.</p>}
            {s.hidden.length > 0 && (
              <details className="re-hidden">
                <summary>حذف‌شده‌ها ({fa(s.hidden.length)})</summary>
                <ul className="pl-found">
                  {s.hidden.map((m) => (
                    <li key={m.id}>
                      <Line m={m} />
                      <button type="button" className="btn" onClick={() => save({ ...s, hidden: s.hidden.filter((y) => y.id !== m.id) }, `«${m.title}» برگردانده شد.`)}>بازگردانی</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      </Section>
    </div>
  );
}
