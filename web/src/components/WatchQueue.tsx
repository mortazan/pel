"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";
import { hrefOf, keyOf, useWatchQueue, wq } from "@/lib/watch-queue";
import { isAuthed } from "@/lib/client";

// دکمه شناور و برگه «صف تماشا» (ویدئو و ریلز)
export default function WatchQueue() {
  const router = useRouter();
  const items = useWatchQueue();
  const [open, setOpen] = useState(false);
  const pop = useRef<HTMLDivElement>(null);
  const fab = useRef<HTMLButtonElement>(null);
  const [auth, setAuth] = useState(false);
  useEffect(() => {
    const f = () => setAuth(isAuthed());
    f();
    window.addEventListener("p3-auth", f);
    return () => window.removeEventListener("p3-auth", f);
  }, []);

  useEffect(() => { if (items.length === 0) setOpen(false); }, [items.length]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); fab.current?.focus(); } };
    window.addEventListener("keydown", k);
    setTimeout(() => pop.current?.querySelector<HTMLElement>("button")?.focus(), 30);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (items.length === 0) return null;
  const n = items.length.toLocaleString("fa-IR");
  const playAt = (i: number) => {
    const it = items[i];
    wq.remove(keyOf(it));
    setOpen(false);
    router.push(hrefOf(it));
  };

  return (
    <>
      <button ref={fab} className="wq-fab" aria-label={`صف تماشا، ${n} مورد`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="queue" size={20} /><span className="wq-n">{n}</span>
      </button>
      {open && (
        <>
          <div className="mm-back" onClick={() => setOpen(false)} aria-hidden />
          <div ref={pop} className="wq-pop" role="dialog" aria-label="صف تماشا">
            <div className="mm-h">
              <b>صف تماشا ({n})</b>
              <button className="linkbtn" onClick={() => setOpen(false)} aria-label="بستن"><Icon name="close" size={18} /></button>
            </div>
            <small className="muted wq-sync">{auth ? "با حساب شما روی همه دستگاه‌ها همگام است." : "فقط روی این دستگاه؛ برای همگام‌سازی وارد شوید."}</small>
            <ol className="wq-list">
              {items.map((it, i) => (
                <li key={keyOf(it)}>
                  <div className="wq-th" style={it.cover ? { backgroundImage: `url(${it.cover})` } : undefined} aria-hidden />
                  <div className="wq-t"><b title={it.title}>{it.title}</b><small className="muted">{it.k === "r" ? "ریلز" : "ویدئو"}{it.artist ? ` · ${it.artist}` : ""}</small></div>
                  <span className="wq-b">
                    <button aria-label="پخش از همین مورد" onClick={() => playAt(i)}><Icon name="play" size={18} /></button>
                    <button aria-label="بالا" disabled={i === 0} onClick={() => wq.move(i, -1)}><Icon name="chevup" size={18} /></button>
                    <button aria-label="پایین" disabled={i === items.length - 1} onClick={() => wq.move(i, 1)}><Icon name="chevdown" size={18} /></button>
                    <button aria-label="حذف از صف" onClick={() => wq.remove(keyOf(it))}><Icon name="trash" size={18} /></button>
                  </span>
                </li>
              ))}
            </ol>
            <div className="row-btns wq-f">
              <button className="btn pri" onClick={() => playAt(0)}><Icon name="play" size={18} />پخش از اول</button>
              <button className="btn" onClick={() => { wq.clear(); setOpen(false); }}>پاک کردن صف</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
