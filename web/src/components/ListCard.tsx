// کارت «لیست پخش» (طرح موزاییک با نوار طلایی): کاور چهار اثر اول در یک شبکه و نوار پایین با عنوان و دکمه پخش
import Link from "@/components/Link";
import Icon from "./Icon";
import { fmtDur } from "@/lib/format";
import ListPlay from "./ListPlay";

export type PlList = { id: number; title: string; description?: string; cover_url?: string; cover_style?: string; covers?: string[] | null; count: number; videos?: number; duration_sec?: number; search?: string };

// نمونه‌های آماده کاور؛ چهار مورد آخر نوشتاری‌اند و به تصویر آثار نیاز ندارند
export const COVER_STYLES: [string, string][] = [
  ["", "چهارتکه"], ["wide", "یک بزرگ و دو کوچک"], ["strips", "نوارهای مورب"], ["fan", "کارت‌های بادبزنی"],
  ["emerald", "زمرد"], ["gold", "طلایی"], ["night", "شب"], ["crimson", "محرم"],
];
const POSTERS = ["emerald", "gold", "night", "crimson"];

export function ListArt({ cover, covers, id, style = "", title = "" }: { cover?: string; covers?: string[] | null; id: number; style?: string; title?: string }) {
  const c = (covers ?? []).filter(Boolean);
  const img = (u: string, i: number) => <span key={i} style={{ backgroundImage: `url("${u}")` }} />;
  const tone = `g${(id % 5) + 1}`;
  if (cover) return <div className={`pl-art ${tone}`}>{img(cover, 0)}</div>;
  if (POSTERS.includes(style)) return <div className={`pl-art poster ${style}`}><b>{title}</b></div>;
  // با کمتر از دو تصویر، چیدمان‌های چندتایی معنا ندارند
  if (c.length < 2) return <div className={`pl-art ${tone}`}>{c.slice(0, 1).map(img)}</div>;
  if (style === "wide") return <div className={`pl-art wide ${c.length < 3 ? "two" : ""}`}>{c.slice(0, 3).map(img)}</div>;
  if (style === "strips") return <div className="pl-art strips">{c.slice(0, 4).map(img)}</div>;
  if (style === "fan") return <div className={`pl-art fan ${tone}`} style={{ backgroundImage: `url("${c[0]}")` }}>{c.slice(0, 3).map(img)}</div>;
  const tiles = c.length >= 4 ? c.slice(0, 4) : c.slice(0, 1);
  return <div className={`pl-art ${tone} ${tiles.length === 4 ? "quad" : ""}`}>{tiles.map(img)}</div>;
}

const fa = (n: number) => n.toLocaleString("fa-IR");

export function listMeta(l: PlList) {
  const n = Number(l.count), d = Number(l.duration_sec);
  return `${fa(n)} اثر${d ? ` · ${fmtDur(d)}` : ""}`;
}

export default function ListCard({ l, fresh = false }: { l: PlList; fresh?: boolean }) {
  const n = Number(l.count), d = Number(l.duration_sec) || 0;
  return (
    <div className={`plc pmo ${fresh ? "fresh" : ""}`}>
      <Link href={`/playlists/${l.id}`} className="pmo-art" aria-label={l.title}>
        <ListArt cover={l.cover_url} covers={l.covers} id={Number(l.id)} style={l.cover_style} title={l.title} />
        <span className="pl-count"><Icon name="queue" size={12} />{fa(n)}</span>
        {fresh && <span className="pmo-new">تازه</span>}
      </Link>
      <div className="pmo-band">
        <div className="pmo-top">
          <h3><Link href={`/playlists/${l.id}`}>{l.title}</Link></h3>
          <ListPlay id={Number(l.id)} title={l.title} />
        </div>
        {/* تعداد اثر در راست و مدت کل در چپ */}
        <div className="pmo-meta">
          <span className="pmo-n"><Icon name="queue" size={13} />{fa(n)} اثر</span>
          {d > 0 && <span className="pmo-d">{fmtDur(d)}</span>}
        </div>
      </div>
    </div>
  );
}

// کارت ویژه: تازه‌ترین لیست پخش، بزرگ و با پس‌زمینه محو از کاور خودش
export function FeaturedList({ l }: { l: PlList }) {
  const bg = l.cover_url || (l.covers ?? []).find(Boolean);
  return (
    <div className="pl-feat">
      {bg && <div className="pl-feat-bg" style={{ backgroundImage: `url("${bg}")` }} aria-hidden />}
      <Link href={`/playlists/${l.id}`} className="pl-feat-art" aria-label={l.title}>
        <ListArt cover={l.cover_url} covers={l.covers} id={Number(l.id)} style={l.cover_style} title={l.title} />
      </Link>
      <div className="pl-feat-t">
        <span className="pl-kick">تازه منتشر شد</span>
        <h3><Link href={`/playlists/${l.id}`}>{l.title}</Link></h3>
        {l.description && <p>{l.description}</p>}
        <small>{listMeta(l)}</small>
        <div className="pl-feat-act">
          <ListPlay id={Number(l.id)} title={l.title} big />
        </div>
      </div>
    </div>
  );
}
