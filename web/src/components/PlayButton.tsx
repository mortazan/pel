"use client";

import { useState } from "react";
import Icon from "./Icon";
import { usePlayer } from "./PlayerProvider";
import { Card } from "@/lib/types";
import { clientFetch, isAuthed, post } from "@/lib/client";
import { parseT } from "@/lib/time";
import MediaMenu from "./menu/MediaMenu";
import { useRouter } from "next/navigation";

export function PlayAudio({ card, list }: { card: Card; list?: Card[] }) {
  const p = usePlayer();
  const on = p.current?.id === card.id && p.playing;
  return (
    <button className="btn pri" onClick={() => {
      if (p.current?.id === card.id) { p.toggle(); return; }
      const t = parseT(new URLSearchParams(window.location.search).get("t"));
      p.play(card, list, t > 0 ? t : undefined);
    }}>
      <Icon name={on ? "pause" : "play"} size={18} />{on ? "توقف" : "پخش"}
    </button>
  );
}

export function Actions({ id, slug, kind, card }: { id: number; slug: string; kind: "audio" | "video"; card?: Card }) {
  const r = useRouter();
  const p = usePlayer();
  const [queued, setQueued] = useState("");
  const [fav, setFav] = useState(false);
  const needLogin = () => { if (!isAuthed()) { r.push("/login?next=" + encodeURIComponent(window.location.pathname)); return true; } return false; };
  return (
    <div className="acts">
      <button className={`btn ${fav ? "pri" : ""}`} onClick={async () => {
        if (needLogin()) return;
        await clientFetch(`/favorites/${id}`, { method: fav ? "DELETE" : "POST" });
        setFav(!fav);
      }}><Icon name="heart" size={18} />علاقه‌مندی</button>
      <button className="btn" onClick={async () => {
        const url = window.location.href;
        if (navigator.share) await navigator.share({ title: document.title, url }).catch(() => {});
        else { await navigator.clipboard.writeText(url); alert("لینک کپی شد"); }
      }}><Icon name="share" size={18} />اشتراک</button>
      {kind === "audio" && card && (
        <>
          <button className="btn" onClick={() => { p.enqueue(card, true); setQueued("به‌زودی پخش می‌شود"); setTimeout(() => setQueued(""), 2000); }}><Icon name="next" size={18} />پخش بعدی</button>
          <button className="btn" onClick={() => { p.enqueue(card, false); setQueued("به صف اضافه شد"); setTimeout(() => setQueued(""), 2000); }}><Icon name="queue" size={18} />افزودن به صف</button>
          {queued && <span role="status" className="muted">{queued}</span>}
        </>
      )}
      <AddToPlaylist id={id} needLogin={needLogin} />
      {card && <MediaMenu card={card} label="بیشتر" className="btn" />}
      {kind === "audio" && (
        <a className="btn" href={`/api/media/${slug}/download`}><Icon name="dl" size={18} />دانلود</a>
      )}
    </div>
  );
}

function AddToPlaylist({ id, needLogin }: { id: number; needLogin: () => boolean }) {
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<{ id: number; title: string }[]>([]);
  const [title, setTitle] = useState("");
  const [msg, setMsg] = useState("");

  async function toggle() {
    if (needLogin()) return;
    if (!open) {
      const lib = await clientFetch<{ playlists?: { id: number; title: string }[] }>("/me/library");
      setLists(lib?.playlists ?? []);
    }
    setOpen(!open);
  }
  async function add(pl: number) {
    const r = await post(`/me/playlists/${pl}/items`, { media_ids: [id] });
    setMsg(r ? "به پلی‌لیست اضافه شد." : "افزودن ناموفق بود.");
  }
  async function create() {
    const r = await clientFetch<{ id: number }>("/me/playlists", { method: "POST", body: JSON.stringify({ title }) });
    if (r?.id) { await add(r.id); setTitle(""); setLists([{ id: r.id, title }, ...lists]); }
  }
  return (
    <div className="menu-wrap">
      <button className="btn" onClick={toggle} aria-expanded={open}><Icon name="lib" size={18} />افزودن به پلی‌لیست</button>
      {open && (
        <div className="menu" role="menu">
          {lists.map((l) => <button key={l.id} role="menuitem" onClick={() => add(l.id)}>{l.title}</button>)}
          <div className="inline">
            <input placeholder="پلی‌لیست جدید…" value={title} onChange={(e) => setTitle(e.target.value)} />
            <button className="btn pri" disabled={!title.trim()} onClick={create}>ساخت</button>
          </div>
          {msg && <small className="muted">{msg}</small>}
        </div>
      )}
    </div>
  );
}
