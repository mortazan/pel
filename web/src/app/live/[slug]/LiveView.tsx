"use client";

import { useEffect, useRef, useState } from "react";
import VideoPlayer from "@/components/VideoPlayer";
import { clientFetch, post } from "@/lib/client";
import { Channel } from "@/lib/types";
import FollowButton from "@/components/FollowButton";

export default function LiveView({ initial, slug }: { initial: Channel; slug: string }) {
  const [ch, setCh] = useState<Channel>(initial);
  const cid = useRef("");
  useEffect(() => {
    cid.current = crypto.randomUUID();
    const tick = async () => {
      const c = await clientFetch<Channel>(`/channels/${slug}`);
      if (c) setCh(c);
      if (document.visibilityState === "visible") post(`/channels/${slug}/heartbeat`, { cid: cid.current });
    };
    tick();
    const id = setInterval(tick, 20000);
    return () => clearInterval(id);
  }, [slug]);

  return (
    <>
      <div className="row-btns" style={{ marginBottom: 12, justifyContent: "space-between" }}>
        <h1 style={{ fontSize: 22 }}>{ch.name}</h1>
        {ch.id ? <FollowButton type="channel" id={Number(ch.id)} next={`/live/${slug}`} /> : null}
      </div>
      {ch.status === "live" && ch.hls_url ? (
        <>
          <VideoPlayer src={ch.hls_url} live />
          <p className="muted" style={{ marginTop: 10 }}><span className="live"><i className="dot" />زنده</span> {ch.viewers ? ` · ${ch.viewers.toLocaleString("fa-IR")} بیننده` : ""} {ch.title_now ? ` · ${ch.title_now}` : ""}</p>
        </>
      ) : (
        <section className="hero">
          <h2>{ch.kind === "radio" ? "رادیو در حال حاضر پخش ندارد" : "پخش زنده در حال حاضر آفلاین است"}</h2>
          {ch.next_title && <p className="muted">برنامه بعدی: {ch.next_title}{ch.next_at ? ` · ${new Date(ch.next_at).toLocaleString("fa-IR")}` : ""}</p>}
        </section>
      )}
      {ch.announcement && <div className="desc" style={{ marginTop: 14 }}>{ch.announcement}</div>}
    </>
  );
}
