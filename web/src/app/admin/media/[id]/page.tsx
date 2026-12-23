"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { clientFetch } from "@/lib/client";
import { aDel, aGet, aPost, aPut, STATUS_FA } from "@/lib/admin";
import CoverReplace from "@/components/admin/CoverReplace";
import { Badge, Field, Notice, Section } from "@/components/admin/ui";
import { useRouter } from "next/navigation";
import TagEditor from "@/components/admin/TagEditor";
import MediaFiles from "@/components/admin/MediaFiles";
import RelatedEditor from "@/components/admin/RelatedEditor";
import LyricSync from "@/components/admin/LyricSync";
import TermsPicker, { emptyTerms, Terms } from "@/components/admin/TermsPicker";
import Icon from "@/components/Icon";

const TAGS = ["title", "artist", "album", "album_artist", "composer", "genre", "date", "track", "publisher", "copyright", "comment"];
const TAG_FA: Record<string, string> = {
  title: "عنوان", artist: "مداح", album: "آلبوم یا مراسم", album_artist: "هنرمند آلبوم", composer: "نغمه‌ساز", genre: "سبک",
  date: "سال", track: "شماره قطعه", publisher: "ناشر", copyright: "حقوق اثر", comment: "توضیح",
};
const PLATFORMS = [["telegram", "تلگرام"], ["instagram", "اینستاگرام"], ["youtube", "یوتیوب"], ["aparat", "آپارات"], ["eitaa", "ایتا"], ["bale", "بله"], ["rubika", "روبیکا"], ["whatsapp", "واتساپ"]];

const TABS: [string, string, string][] = [
  ["info", "اطلاعات", "info"], ["terms", "دسته‌بندی و افراد", "grid"], ["lyrics", "متن و زمان‌بندی", "text"],
  ["files", "فایل‌ها و کاور", "image"], ["related", "آثار مرتبط", "link"], ["publish", "انتشار", "send"],
];

// ارقام فارسی یا لاتین → عدد
const toNum = (s: string) => Number(s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))) || 0;
// سال‌های قمری متناظر با یک سال شمسی
function hijriOf(sh: number) {
  try {
    const f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric" });
    const a = parseInt(f.format(new Date(Date.UTC(sh + 621, 2, 22))), 10), b = parseInt(f.format(new Date(Date.UTC(sh + 622, 2, 19))), 10);
    const n = (x: number) => x.toLocaleString("fa-IR", { useGrouping: false });
    return a === b ? n(a) : `${n(a)}–${n(b)}`;
  } catch { return ""; }
}

export default function EditMedia() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [m, setM] = useState<any>(null);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [notify, setNotify] = useState(true);
  const [info, setInfo] = useState({ title: "", description: "" });
  const [yr, setYr] = useState<{ sh: string; hq: string } | null>(null);
  const [lyr, setLyr] = useState({ poet: "", plain: "", lrc: "", reviewed: false });
  const [lyrSaved, setLyrSaved] = useState<string | null>(null);
  const [lyrMsg, setLyrMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [credits, setCredits] = useState<{ role: string; name: string }[]>([]);
  const [tags, setTags] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [draft, setDraft] = useState<any>(null);
  const [pub, setPub] = useState<{ platforms: string[]; caption: string }>({ platforms: [], caption: "" });
  // زبانه فعال در نشانی (#lyrics) می‌ماند تا با بازخوانی صفحه از دست نرود
  const [tab, setTab] = useState("info");
  // تعداد فایل‌ها و آثار مرتبطِ دستی (برای رنگ و شمارنده سربرگ‌ها)
  const [nFiles, setNFiles] = useState<number | null>(null);
  const [nRel, setNRel] = useState(0);
  useEffect(() => { const h = window.location.hash.slice(1); if (TABS.some((t) => t[0] === h)) setTab(h); }, []);
  const pick = (t: string) => { setTab(t); history.replaceState(null, "", `#${t}`); };

  const say = (t: string, ok = true) => { setMsg(t); setBad(!ok); };

  const load = useCallback(async () => {
    const d = await aGet<any>(`/media/${id}`);
    if (!d) return;
    setM(d);
    setTerms((cur) => cur ?? { ...emptyTerms(), ...d.terms });
    setInfo((cur) => cur.title ? cur : { title: d.title, description: d.description });
    setYr((cur) => cur ?? { sh: d.year_sh ? String(d.year_sh) : "", hq: d.year_hq ? String(d.year_hq) : "" });
    const srv = { poet: d.lyrics?.poet ?? "", plain: d.lyrics?.plain ?? "", lrc: d.lyrics?.lrc ?? "", reviewed: d.lyrics ? !d.lyrics.needs_review : false };
    setLyrSaved((cur) => cur ?? JSON.stringify(srv));
    setLyr((cur) => cur.plain || cur.lrc ? cur : srv);
    setCredits((cur) => cur.length ? cur : d.credits ?? []);
    setTags((cur) => Object.keys(cur).length ? cur : d.tags ?? {});
  }, [id]);

  useEffect(() => {
    load();
    aGet(`/media/${id}/ai-draft`).then(setDraft);
  }, [id, load]);

  // تا زمانی که در حال پردازش است، وضعیت را هر ۵ ثانیه تازه می‌کند
  useEffect(() => {
    if (!m || !["uploaded", "processing"].includes(m.status)) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [m, load]);

  const lyrDirty = lyrSaved !== null && JSON.stringify(lyr) !== lyrSaved;
  // آخرین وضعیت برای ذخیره هنگام ترک صفحه (بستن تب یا رفتن به صفحه دیگری از منوی پنل)
  const latest = useRef({ lyr, dirty: lyrDirty });
  latest.current = { lyr, dirty: lyrDirty };
  const saving = useRef(false);
  const saveLyrics = useCallback(async (auto = false) => {
    if (saving.current) return;
    saving.current = true;
    const body = { ...latest.current.lyr };
    setLyrMsg({ t: auto ? "در حال ذخیره خودکار…" : "در حال ذخیره…", ok: true });
    let status = 0, detail = "";
    // خطاهای گذرا (اتصال کهنه، ۴۰۸، ۵۰۲ تا ۵۰۴، قطع شبکه) تا سه بار با فاصله دوباره امتحان می‌شوند؛ ذخیره متن تکراری بی‌خطر است.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 700 * attempt));
      status = 0; detail = "";
      try {
        const res = await fetch(`/api/admin/media/lyrics?id=${id}`, {
          method: "PUT", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json", "X-Requested-With": "plan3" },
          body: JSON.stringify(body),
        });
        status = res.status;
        if (!res.ok) { try { detail = (await res.json())?.error ?? ""; } catch {} }
      } catch { status = 0; }
      if (!(status === 0 || status === 408 || status === 500 || status === 425 || status === 429 || status === 502 || status === 503 || status === 504)) break;
    }
    saving.current = false;
    if (status >= 200 && status < 300) {
      setLyrSaved(JSON.stringify(body));
      setLyrMsg({ t: body.lrc.trim() ? (auto ? "متن و زمان‌بندی خودکار ذخیره شد." : "متن و زمان‌بندی ذخیره شد.") : (auto ? "متن خودکار ذخیره شد (بدون زمان‌بندی)." : "متن ذخیره شد (بدون زمان‌بندی)."), ok: true });
      return;
    }
    const why = status === 0 ? "اتصال به سرور برقرار نشد (اینترنت یا فیلترشکن را بررسی کنید)."
      : status === 401 || status === 403 ? "نشست ورود منقضی شده است؛ در یک تب دیگر دوباره وارد پنل شوید و همین‌جا «ذخیره متن» را بزنید (متن شما از دست نرفته است)."
      : status === 408 ? "زمان انتظار درخواست تمام شد؛ احتمالاً reverse proxy یا CDN بین مرورگر و سرور مشکل دارد."
      : status === 413 ? "حجم درخواست از سقف reverse proxy بیشتر است."
      : status === 502 || status === 503 || status === 504 ? `سرور پاسخ نمی‌دهد${detail ? ` — ${detail}` : ""}. خروجی «docker compose logs --since 10m web api» را برای پشتیبانی بفرستید.`
      : `خطای سرور${detail ? `: ${detail}` : ""}`;
    setLyrMsg({ t: `ذخیره متن ناموفق بود (کد ${status || "—"}). ${why}`, ok: false });
  }, [id]);
  // ذخیره خودکار: ۴ ثانیه پس از آخرین تغییر متن یا ثبت زمان، بدون نیاز به زدن «ذخیره متن»
  useEffect(() => {
    if (!lyrDirty) return;
    const t = setTimeout(() => saveLyrics(true), 4000);
    return () => clearTimeout(t);
  }, [lyr, lyrDirty, lyrSaved, saveLyrics]);
  // اگر پیش از ذخیره خودکار صفحه ترک شود (منوی پنل، بستن تب، بازخوانی)، آخرین تغییرات با keepalive فرستاده می‌شود
  useEffect(() => {
    const flush = () => {
      if (!latest.current.dirty) return;
      latest.current.dirty = false;
      fetch(`/api/admin/media/lyrics?id=${id}`, {
        method: "PUT", keepalive: true, credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Requested-With": "plan3" },
        body: JSON.stringify(latest.current.lyr),
      }).catch(() => {});
    };
    const h = (e: BeforeUnloadEvent) => { if (latest.current.dirty) { flush(); e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("beforeunload", h); window.removeEventListener("pagehide", flush); flush(); };
  }, [id]);

  const run = async (p: Promise<any>, ok = "ذخیره شد.") => { const r = await p; say(r ? ok : "عملیات ناموفق بود.", !!r); if (r) load(); return r; };

  async function saveInfo() {
    const a = await aPut(`/media/${id}`, info);
    const y = yr ? toNum(yr.sh) : 0, h = yr ? toNum(yr.hq) : 0;
    if (yr && ((y && (y < 1250 || y > 1600)) || (h && (h < 1250 || h > 1600)))) { say("سال باید عددی چهاررقمی (مثلاً ۱۴۰۳ یا ۱۴۴۶) باشد.", false); return; }
    if (a && yr && !(await aPut(`/media/${id}/year`, { year_sh: y, year_hq: h }))) { say("ذخیره سال ناموفق بود.", false); return; }
    const t = a && terms ? await aPut<{ lyrics_poet: string }>(`/media/${id}/terms`, terms) : null;
    say(t ? "ذخیره شد." : "عملیات ناموفق بود.", !!t);
    if (!t) return;
    // اگر متن تغییر ذخیره‌نشده ندارد، نام شاعر تازه جایگزین می‌شود تا ذخیره بعدی آن را برنگرداند
    if (t.lyrics_poet) {
      if (!latest.current.dirty) setLyrSaved((cur) => (cur ? JSON.stringify({ ...JSON.parse(cur), poet: t.lyrics_poet }) : cur));
      setLyr((cur) => ({ ...cur, poet: t.lyrics_poet }));
    }
    load();
  }

  if (!m) return <p className="muted">در حال بارگذاری…</p>;
  const isAudio = m.kind === "audio";
  const fa = (n: number) => Number(n || 0).toLocaleString("fa-IR");
  const saveBar = (
    <div className="form-foot">
      <button className="btn pri" onClick={saveInfo}><Icon name="check" size={16} />ذخیره اطلاعات و دسته‌بندی</button>
      <span className="muted">نسخه قبلی در تاریخچه می‌ماند؛ آدرس صفحه و آمار حفظ می‌شود.</span>
    </div>
  );
  // زبانه‌ها فقط پنهان می‌شوند (نه حذف) تا وضعیت ویرایشگرها و ثبت زمان مصرع‌ها با جابه‌جایی از بین نرود
  // سربرگ‌هایی که اطلاعات دارند رنگ متفاوت می‌گیرند
  const filled: Record<string, boolean> = {
    info: !!(info.title.trim() || info.description.trim()),
    terms: (!!terms && Object.values(terms).some((v) => v.length > 0)) || credits.some((c) => c.role && c.name),
    lyrics: !!(lyr.plain.trim() || lyr.lrc.trim()),
    files: !!m.cover_url || (nFiles ?? 0) > 0,
    related: nRel > 0,
    publish: m.status === "published",
  };
  const pane = (k: string) => ({ hidden: tab !== k, role: "tabpanel", id: `pane-${k}`, "aria-labelledby": `tab-${k}`, className: "tab-pane" });

  return (
    <>
      <header className="ed-head">
        <span className={`ed-cv ${isAudio ? "sq" : ""}`} style={m.cover_url ? { backgroundImage: `url(${m.cover_url})` } : undefined}>
          <Icon name={isAudio ? "audio" : "video"} size={16} />
        </span>
        <div className="ed-t">
          <div className="ed-tt"><h1>{m.title}</h1><Badge status={m.status}>{STATUS_FA[m.status] ?? m.status}</Badge></div>
          <small className="muted">
            {isAudio ? "صوت" : "ویدئو"}{m.duration_sec ? ` · ${Math.round(m.duration_sec / 60).toLocaleString("fa-IR")} دقیقه` : ""}
            {` · ${m.rating_count ? `امتیاز ${Number(m.rating_avg).toLocaleString("fa-IR")} (${fa(m.rating_count)} رأی)` : "بدون رأی"}`}
            {m.views !== undefined ? ` · ${fa(m.views)} بازدید` : ""}
          </small>
        </div>
        <div className="ed-act">
          {m.status === "draft" && <>
            <label className="chk"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> اعلان به دنبال‌کنندگان</label>
            <button className="btn pri" onClick={() => run(aPost(`/media/${id}/publish${notify ? "" : "?notify=0"}`), "منتشر شد.")}><Icon name="send" size={15} />انتشار</button>
          </>}
          {m.status === "published" && <>
            <Link className="btn" href={`/m/${m.slug}`} target="_blank"><Icon name="eye" size={15} />مشاهده</Link>
            <button className="btn" onClick={() => run(aPost(`/media/${id}/unpublish`), "از حالت انتشار خارج شد.")}>لغو انتشار</button>
          </>}
          <button className="btn danger ib-sq" title="حذف اثر" aria-label="حذف اثر" onClick={async () => { if (confirm("اثر و فایل‌هایش برای همیشه حذف شود؟")) { await aDel(`/media/${id}`); router.push("/admin/media"); } }}><Icon name="trash" size={16} /></button>
        </div>
      </header>
      {["uploaded", "processing"].includes(m.status) && <p className="notice">پردازش در جریان است؛ صفحه خودکار به‌روز می‌شود.</p>}
      {m.status === "failed" && <p className="notice bad">پردازش ناموفق بود. فایل را در زبانه «فایل‌ها و کاور» دوباره جایگزین کنید یا لاگ Worker را ببینید.</p>}
      <Notice msg={msg} ok={!bad} />

      <nav className="ftabs" role="tablist" aria-label="بخش‌های ویرایش اثر">
        {TABS.map(([k, l, i]) => (
          <button key={k} id={`tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`pane-${k}`} className={`${tab === k ? "on" : ""}${filled[k] ? " has" : ""}`} onClick={() => pick(k)}>
            <Icon name={i} size={16} /><span>{l}</span>
            {k === "files" && !!nFiles && <em className="cnt">({nFiles.toLocaleString("fa-IR")})</em>}
            {filled[k] && <span className="sr-only"> — دارای اطلاعات</span>}
            {k === "lyrics" && lyrDirty && <i className="dot" aria-label="ذخیره‌نشده" />}
            {k === "lyrics" && m.lyrics?.needs_review && !lyrDirty && <i className="dot warn" aria-label="نیازمند بازبینی" />}
          </button>
        ))}
      </nav>

      <div {...pane("info")}>
        <Section title="اطلاعات اصلی">
          <Field label="عنوان"><input value={info.title} onChange={(e) => setInfo({ ...info, title: e.target.value })} /></Field>
          <div className="yr-fields">
            <Field label="سال شمسی" hint={yr?.sh ? "آرشیو سالانه سایت بر اساس این سال است." : `خالی بماند، سال ثبت در سایت (${Number(m.year_auto || 0).toLocaleString("fa-IR", { useGrouping: false })}) حساب می‌شود.`}>
              <input inputMode="numeric" dir="ltr" placeholder={m.year_auto ? Number(m.year_auto).toLocaleString("fa-IR", { useGrouping: false }) : "۱۴۰۳"} value={yr?.sh ?? ""} onChange={(e) => setYr({ hq: yr?.hq ?? "", sh: e.target.value.replace(/[^\d۰-۹]/g, "").slice(0, 4) })} />
            </Field>
            <Field label="سال قمری" hint={yr?.sh && toNum(yr.sh) > 1250 ? `سال ${toNum(yr.sh).toLocaleString("fa-IR", { useGrouping: false })} شمسی ≈ ${hijriOf(toNum(yr.sh))} قمری` : "اختیاری؛ مثلاً ۱۴۴۶"}>
              <input inputMode="numeric" dir="ltr" placeholder="۱۴۴۶" value={yr?.hq ?? ""} onChange={(e) => setYr({ sh: yr?.sh ?? "", hq: e.target.value.replace(/[^\d۰-۹]/g, "").slice(0, 4) })} />
            </Field>
          </div>
          <Field label="توضیحات" hint="در صفحه اثر و نتایج جست‌وجو نمایش داده می‌شود."><textarea rows={5} value={info.description} onChange={(e) => setInfo({ ...info, description: e.target.value })} /></Field>
          {saveBar}
        </Section>
        {draft?.draft && (
          <Section title="پیش‌نویس هوش مصنوعی (نیازمند بازبینی)">
            <dl className="kv">
              {Object.entries(draft.draft as Record<string, any>).map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd>{Array.isArray(v) ? v.join("، ") : String(v)}</dd></div>
              ))}
            </dl>
            <div className="row-btns">
              <button className="btn" onClick={() => setInfo({ ...info, description: String(draft.draft.meta_description ?? info.description) })}>استفاده از توضیح متا</button>
              <button className="btn" onClick={() => { setPub({ ...pub, caption: String(draft.draft.caption ?? "") }); pick("publish"); }}>استفاده از کپشن</button>
            </div>
          </Section>
        )}
        <Section title="نظرات و امتیاز">
          <p className="muted">
            امتیاز: {m.rating_count ? `${Number(m.rating_avg).toLocaleString("fa-IR")} (${fa(m.rating_count)} رأی)` : "هنوز رأیی ندارد"}
          </p>
          <label className="chk"><input type="checkbox" checked={!!m.comments_locked} onChange={(e) => run(aPut(`/media/${id}/comments-lock`, { locked: e.target.checked }), e.target.checked ? "نظرات بسته شد." : "نظرات باز شد.")} /> بستن نظرات این اثر (نظرهای قبلی دیده می‌شوند)</label>
        </Section>
      </div>

      <div {...pane("terms")}>
        <Section title="دسته‌بندی اثر">
          <p className="muted">از هر گروه می‌توانید هیچ، یک یا چند مورد انتخاب کنید. اثری که سخنران داشته باشد در «سخنرانی‌ها» نمایش داده می‌شود.</p>
          {terms && <TermsPicker value={terms} onChange={setTerms} />}
          {saveBar}
        </Section>
        <TagEditor id={id} />
        <Section title="شناسنامه تولید">
          {!credits.length && <p className="muted">هنوز ردیفی ثبت نشده است.</p>}
          {credits.map((c, i) => (
            <div className="inline" key={i}>
              <input placeholder="نقش (مثلاً شاعر، تدوینگر)" value={c.role} onChange={(e) => setCredits(credits.map((x, j) => j === i ? { ...x, role: e.target.value } : x))} />
              <input placeholder="نام" value={c.name} onChange={(e) => setCredits(credits.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <button className="btn danger ib-sq" aria-label="حذف ردیف" onClick={() => setCredits(credits.filter((_, j) => j !== i))}><Icon name="trash" size={15} /></button>
            </div>
          ))}
          <div className="row-btns">
            <button className="btn" onClick={() => setCredits([...credits, { role: "", name: "" }])}><Icon name="plus" size={15} />افزودن ردیف</button>
            <button className="btn pri" onClick={() => run(aPut(`/media/${id}/credits`, credits.filter((c) => c.role && c.name)))}>ذخیره شناسنامه</button>
          </div>
        </Section>
      </div>

      <div {...pane("lyrics")}>
        <Section title="متن شعر و زمان‌بندی">
          {m.lyrics?.needs_review && <p className="notice">این متن خودکار تولید شده و هنوز بازبینی نشده است.</p>}
          <div className="grid2">
            <Field label="متن ساده (هر خط یک مصرع)"><textarea rows={12} value={lyr.plain} onChange={(e) => setLyr({ ...lyr, plain: e.target.value })} /></Field>
            <Field label="متن زمان‌بندی‌شده (فرمت LRC)" hint="مثال: [01:23.50] متن مصرع"><textarea dir="ltr" rows={12} value={lyr.lrc} onChange={(e) => setLyr({ ...lyr, lrc: e.target.value })} /></Field>
          </div>
          <label className="chk"><input type="checkbox" checked={lyr.reviewed} onChange={(e) => setLyr({ ...lyr, reviewed: e.target.checked })} /> بازبینی و تأیید شده است</label>
          <div className="form-foot">
            <button className="btn pri" onClick={() => saveLyrics(false)}><Icon name="check" size={16} />ذخیره متن</button>
            {lyrMsg?.ok === false ? <span className="notice bad" role="status">{lyrMsg.t}</span>
              : lyrDirty ? <span className="notice" role="status">تغییرات چند لحظه دیگر خودکار ذخیره می‌شود…</span>
              : lyrMsg && <span className={`notice ${lyrMsg.ok ? "ok" : "bad"}`} role="status">{lyrMsg.t}</span>}
          </div>
        </Section>
        <Section title="ثبت زمان مصرع‌ها هنگام شنیدن">
          <LyricSync card={{ id: Number(id), slug: m.slug, title: m.title, kind: m.kind, cover_url: m.cover_url, duration_sec: m.duration_sec, stream_url: m.stream_url || undefined }} plain={lyr.plain} lrc={lyr.lrc} onApply={(lrc, plain) => setLyr((cur) => ({ ...cur, lrc, plain }))} />
        </Section>
      </div>

      <div {...pane("files")}>
        <CoverReplace id={id} m={m} onDone={(t, ok) => { say(t, ok); if (ok) load(); }} />
        <MediaFiles key={id} id={id} onCount={setNFiles} />
        {isAudio && (
          <Section title="اطلاعات ID3 نسخه دانلودی">
            <div className="grid3">{TAGS.map((t) => (
              <Field key={t} label={`${TAG_FA[t]} (${t})`}><input value={tags[t] ?? ""} onChange={(e) => setTags({ ...tags, [t]: e.target.value })} /></Field>
            ))}</div>
            <div className="row-btns">
              <button className="btn pri" onClick={() => run(aPut(`/media/${id}/tags`, tags))}>ذخیره</button>
              <label className="chk"><input type="checkbox" checked={m.downloadable} onChange={(e) => run(aPut(`/media/${id}/downloadable`, { downloadable: e.target.checked }), "ذخیره شد.")} /> دانلود برای کاربران مجاز است</label>
            </div>
            <p className="muted">فایل اصلی تغییر نمی‌کند؛ نسخه MP3 دانلودی با این اطلاعات و کاور ساخته می‌شود.</p>
          </Section>
        )}
        {m.kind === "video" && m.hls_path && (
          <Section title="پیش‌نمایش نوار زمان">
            <p className="muted">{m.has_thumbs ? "تصاویر پیش‌نمایش ساخته شده است و هنگام حرکت موس روی نوار زمان نمایش داده می‌شود." : "هنوز ساخته نشده است (بعد از پردازش خودکار در صف می‌رود)."}</p>
            <div><button className="btn" onClick={() => run(aPost(`/media/${id}/thumbs`), "در صف ساخت قرار گرفت؛ چند دقیقه بعد صفحه را تازه کنید.")}>{m.has_thumbs ? "ساخت دوباره" : "ساخت اکنون"}</button></div>
          </Section>
        )}
      </div>

      <div {...pane("related")}>
        <RelatedEditor id={id} onCount={setNRel} />
      </div>

      <div {...pane("publish")}>
        {m.status === "published" ? (
          <Section title="انتشار در شبکه‌ها">
            <div className="checks">{PLATFORMS.map(([k, l]) => (
              <label key={k}><input type="checkbox" checked={pub.platforms.includes(k)} onChange={(e) => setPub({ ...pub, platforms: e.target.checked ? [...pub.platforms, k] : pub.platforms.filter((x) => x !== k) })} />{l}</label>
            ))}</div>
            <Field label="کپشن"><textarea rows={4} value={pub.caption} onChange={(e) => setPub({ ...pub, caption: e.target.value })} /></Field>
            <div><button className="btn pri" disabled={!pub.platforms.length} onClick={() => run(aPost("/publish-jobs", { media_id: Number(id), ...pub }), "به صف انتشار اضافه شد.")}>افزودن به صف</button></div>
            <p className="muted">فعلاً فقط تلگرام خودکار منتشر می‌شود؛ بقیه به‌عنوان «دستی» ثبت می‌شوند.</p>
          </Section>
        ) : (
          <Section title="انتشار">
            <p className="muted">برای ارسال به شبکه‌های اجتماعی، ابتدا اثر را از دکمه «انتشار» بالای صفحه منتشر کنید.</p>
          </Section>
        )}
      </div>
    </>
  );
}
