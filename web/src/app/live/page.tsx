import Link from "@/components/Link";
import { apiGet } from "@/lib/server";
import { Channel } from "@/lib/types";

export const revalidate = 15;
export const metadata = { title: "پخش زنده و رادیو" };

export default async function LiveList() {
  const ch = (await apiGet<Channel[]>("/channels", 15)) ?? [];
  return (
    <>
      <div className="sec"><h2>پخش زنده و رادیو</h2></div>
      {ch.length === 0 && <p className="muted">کانالی ثبت نشده است.</p>}
      <div className="arow">
        {ch.map((c) => (
          <Link key={c.slug} href={`/live/${c.slug}`} className="ar">
            <div>
              {c.status === "live" ? <span className="live"><i className="dot" />زنده</span> : <small className="muted">آفلاین</small>}
              <br /><b>{c.name}</b><br />
              <small className="muted">{c.title_now || c.next_title || (c.kind === "radio" ? "رادیو" : "")}</small>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
