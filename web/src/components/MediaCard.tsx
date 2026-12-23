import Link from "@/components/Link";
import { Card } from "@/lib/types";
import { fmtDur, fmtViews } from "@/lib/format";
import CardPlay from "./CardPlay";
import Icon from "./Icon";
import MediaMenu from "./menu/MediaMenu";

const grads = ["g1", "g2", "g3", "g4", "g5"];

export default function MediaCard({ c, list }: { c: Card; list?: Card[] }) {
  const audio = c.kind === "audio";
  return (
    <article className={`card ${audio ? "is-audio" : "is-video"}`}>
      <div className="cvw">
      <Link href={`/m/${c.slug}`} aria-label={c.title} className="th-link">
        <div className={`th ${grads[c.id % grads.length]}`} style={c.cover_url ? { backgroundImage: `url(${c.cover_url})` } : undefined}>
          <span className="kind" title={audio ? "صوت" : "ویدئو"} aria-label={audio ? "صوت" : "ویدئو"}><Icon name={audio ? "audio" : "video"} size={13} /></span>
          {!!c.duration_sec && <span className="dur">{fmtDur(c.duration_sec)}</span>}
          {!audio && <span className="vplay" aria-hidden><Icon name="play" size={14} /></span>}
        </div>
      </Link>
      <CardPlay card={c} list={list} />
      </div>
      <div className="card-meta">
        <div>
          <h3><Link href={`/m/${c.slug}`}>{c.title}</Link></h3>
          <small>
            {c.artist?.slug ? <Link href={`/artists/${c.artist.slug}`}>{c.artist.name}</Link> : c.artist?.name}
            {c.views ? <span className="views"> · {fmtViews(c.views)} بازدید</span> : null}
          </small>
        </div>
        <MediaMenu card={c} />
      </div>
    </article>
  );
}
