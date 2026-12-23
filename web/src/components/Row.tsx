import Link from "@/components/Link";
import { Card } from "@/lib/types";
import MediaCard from "./MediaCard";
import PlayAll from "./PlayAll";
import Carousel from "./Carousel";

export default function Row({ title, items, href, playAll = false, icon }: { title: string; items: Card[]; href?: string; playAll?: boolean; icon?: string }) {
  if (!items.length) return null;
  const audio = items.filter((c) => c.kind === "audio").length;
  const actions = (
    <>
      {playAll && audio > 1 && <PlayAll items={items} label="پخش همه" small />}
      {href && <Link href={href} className="more-link">همه</Link>}
    </>
  );
  // ردیفی که بیشترش صوت است، کارت مربعی می‌گیرد
  const sq = audio > items.length / 2;
  return (
    <Carousel title={title} icon={icon ?? (sq ? "audio" : "video")} actions={actions} className={sq ? "car-sq" : ""}>
      {items.map((c) => <MediaCard key={c.id} c={c} list={items} />)}
    </Carousel>
  );
}
