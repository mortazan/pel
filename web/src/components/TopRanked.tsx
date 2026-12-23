"use client";

import Link from "@/components/Link";
import { useState } from "react";
import Icon from "./Icon";
import { fmtDur } from "@/lib/format";

type T = { id: number; slug: string; title: string; kind: string; cover_url?: string; duration_sec?: number; artist?: string; rating_avg?: number; rating_count?: number; views?: number };
const fa = (n: number, d = 0) => n.toLocaleString("fa-IR", { maximumFractionDigits: d, minimumFractionDigits: d });
// بازدیدهای بزرگ به‌صورت کوتاه: ۱٫۲ هزار، ۳ میلیون
const short = (n: number) => (n >= 1e6 ? `${fa(n / 1e6, n < 1e7 ? 1 : 0)} میلیون` : n >= 1e4 ? `${fa(n / 1e3, 0)} هزار` : n >= 1e3 ? `${fa(n / 1e3, 1)} هزار` : fa(n));

// «بالاترین امتیاز» و «پربازدیدترین» در دو زبانه، به‌صورت فهرست رتبه‌دار و فشرده
export default function TopRanked({ items, viewed = [] }: { items: T[]; viewed?: T[] }) {
  const [tab, setTab] = useState<"rated" | "viewed">(items.length ? "rated" : "viewed");
  if (!items.length && !viewed.length) return null;
  const list = (tab === "rated" ? items : viewed).slice(0, 9);
  const tabs: ["rated" | "viewed", string, string, number][] = [["rated", "بالاترین امتیاز", "star", items.length], ["viewed", "پربازدیدترین", "eye", viewed.length]];
  return (
    <section className="car-sec rk-sec">
      <div className="sec">
        <div className="rk-tabs" role="tablist" aria-label="رتبه‌بندی آثار">
          {tabs.filter(([, , , n]) => n > 0).map(([k, l, ic]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              <Icon name={ic} size={16} /><span>{l}</span>
            </button>
          ))}
        </div>
      </div>
      <ol className={`rk ${tab}`} key={tab}>
        {list.map((t, i) => (
          <li key={t.id}>
            <Link href={`/m/${t.slug}`}>
              <b className="rk-n">{fa(i + 1)}</b>
              <span className={`rk-th ${t.kind === "audio" ? "sq" : ""}`} style={t.cover_url ? { backgroundImage: `url(${t.cover_url})` } : undefined}>
                <Icon name={t.kind === "audio" ? "audio" : "video"} size={12} />
              </span>
              <span className="rk-t"><strong>{t.title}</strong><small>{t.artist}{t.duration_sec ? ` · ${fmtDur(t.duration_sec)}` : ""}</small></span>
              {tab === "rated"
                ? !!t.rating_avg && <span className="rk-s"><Icon name="star" size={12} />{fa(Number(t.rating_avg), 1)}</span>
                : <span className="rk-s rk-v" title={`${fa(Number(t.views ?? 0))} بازدید`}><Icon name="eye" size={12} />{short(Number(t.views ?? 0))}</span>}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
