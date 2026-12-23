import { categoryPath } from "@/lib/paths";
import Link from "@/components/Link";
import { apiGet } from "@/lib/server";
import { normCard } from "@/lib/types";
import Row from "@/components/Row";
import HomeFeed from "@/components/HomeFeed";
import SmartHome, { SmartData } from "@/components/SmartHome";
import Carousel from "@/components/Carousel";
import ListCard, { PlList } from "@/components/ListCard";
import TopRanked from "@/components/TopRanked";
import Icon from "@/components/Icon";

export const revalidate = 60;

type Home = { new?: any[]; popular?: any[]; live?: any[] };
type Items = { items?: any[] };

export default async function HomePage() {
  const [home, cats, top, tags, vids, auds, smart, lists, viewed] = await Promise.all([
    apiGet<Home>("/home"),
    apiGet<any[]>("/categories", 600),
    apiGet<any[]>("/top-rated?limit=12", 600),
    apiGet<any[]>("/tags?featured=1&limit=14", 300),
    apiGet<Items>("/media?kind=video&limit=14", 120),
    apiGet<Items>("/media?kind=audio&limit=14", 120),
    apiGet<SmartData>("/smart", 120),
    apiGet<PlList[]>("/lists", 60),
    apiGet<any[]>("/top-viewed?limit=12", 600),
  ]);
  const live = home?.live?.[0];
  // تازه‌ترین لیست‌ها اول (ترتیب سرور بر اساس چینش دستی است)
  const pls = [...(lists ?? [])].sort((a, b) => Number(b.id) - Number(a.id));
  return (
    <div className="home">
      <nav className="chips" aria-label="دسته‌بندی‌ها">
        <Link href="/" className="chip on">همه</Link>
        {/* مناسبت‌ها: فقط آن‌هایی که به امروز نزدیک‌اند */}
        {(smart?.active ?? []).slice(0, 4).map((o) => <Link key={o.slug} href={categoryPath(o.slug, "occasion")} className="chip occ"><Icon name="sparkle" size={13} />{o.name}</Link>)}
        {(cats ?? []).filter((c) => !c.parent_id && c.kind !== "occasion").slice(0, 14).map((c) => (
          <Link key={c.id} href={categoryPath(c.slug, c.kind)} className="chip">{c.name}</Link>
        ))}
      </nav>
      {!!tags?.length && (
        <nav className="chips tagrow" aria-label="برچسب‌های پرکاربرد">
          {tags.map((t) => <Link key={t.slug} href={`/tags/${encodeURIComponent(t.slug)}`} className="chip tag">{t.name}</Link>)}
          <Link href="/tags" className="chip tag more">همه برچسب‌ها</Link>
        </nav>
      )}

      {!!pls.length && (
        <section className="plh" aria-label="لیست‌های پخش">
          <Carousel title="لیست‌های پخش" className="car-lists bare">
            {pls.slice(0, 14).map((l, i) => <ListCard key={l.id} l={l} fresh={i === 0} />)}
          </Carousel>
        </section>
      )}

      {live && (
        <Link href={`/live/${live.slug}`} className="live-strip">
          <span className="live"><i className="dot" />پخش زنده</span>
          <b>{live.title_now || live.name}</b>
          <span className="muted">تماشا ‹</span>
        </Link>
      )}

      <Row title="تازه‌ترین ویدئوها" icon="video" items={(vids?.items ?? []).map(normCard)} href="/browse/video" />
      <Row title="تازه‌های صوتی" icon="audio" items={(auds?.items ?? []).map(normCard)} href="/browse/audio" playAll />
      <SmartHome initial={smart} />
      <HomeFeed />
      <TopRanked items={top ?? []} viewed={viewed ?? []} />
      <Row title="محبوب‌ترین‌های ماه" icon="fire" items={(home?.popular ?? []).map(normCard)} />
      {!home && <p className="muted" style={{ marginTop: 40 }}>در حال حاضر ارتباط با سرور برقرار نیست.</p>}
    </div>
  );
}
