"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import Icon from "./Icon";
import SearchBox from "./SearchBox";
import ThemeToggle from "./ThemeToggle";
import { clientFetch, isAdmin, isAuthed } from "@/lib/client";

const fa = (n: number) => (n > 99 ? "۹۹+" : n.toLocaleString("fa-IR"));

export default function TopBar() {
  const [logged, setLogged] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [unread, setUnread] = useState(0);
  const [inbox, setInbox] = useState(0);
  useEffect(() => {
    const sync = () => { setLogged(isAuthed()); setAdmin(isAdmin()); };
    const poll = async () => {
      if (!isAuthed()) { setUnread(0); setInbox(0); return; }
      const [f, n] = await Promise.all([
        clientFetch<{ count: number }>("/me/feed/unread"),
        clientFetch<{ count: number }>("/me/notifications/count"),
      ]);
      setUnread(f?.count ?? 0);
      setInbox(n?.count ?? 0);
    };
    const onAuth = () => { sync(); poll(); };
    const onSeen = () => setUnread(0);
    const onInbox = (e: Event) => setInbox((e as CustomEvent<number>).detail ?? 0);
    sync();
    window.addEventListener("p3-auth", onAuth);
    window.addEventListener("p3-feed-seen", onSeen);
    window.addEventListener("p3-notif-count", onInbox);
    const id = setInterval(poll, 2 * 60 * 1000);
    return () => {
      window.removeEventListener("p3-auth", onAuth);
      window.removeEventListener("p3-feed-seen", onSeen);
      window.removeEventListener("p3-notif-count", onInbox);
      clearInterval(id);
    };
  }, []);
  return (
    <header className="top">
      <Link href="/" className="top-logo" aria-label="Plan3">P۳</Link>
      <SearchBox />
      <div className="top-act">
        <ThemeToggle />
        {admin && (
          <Link href="/admin" className="top-admin" aria-label="پنل مدیریت" title="پنل مدیریت">
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" d="M12 2.8 4.5 5.6v5.6c0 4.6 3.1 8.5 7.5 10 4.4-1.5 7.5-5.4 7.5-10V5.6Z" /><path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" d="m8.8 11.9 2.2 2.2 4.3-4.4" /></svg>
            <span>پنل مدیریت</span>
          </Link>
        )}
        {logged && (
          <Link href="/notifications" className="ib" aria-label={inbox > 0 ? `اعلان‌ها، ${inbox} خوانده‌نشده` : "اعلان‌ها"}>
            <Icon name="bell" size={19} />{inbox > 0 && <span className="ubadge">{fa(inbox)}</span>}
          </Link>
        )}
        <Link href={logged ? (unread > 0 ? "/library?tab=feed" : "/library") : "/login"} className={`ib acc ${logged ? "in" : ""}`} aria-label={logged ? "حساب من" : "ورود"}><Icon name="user" size={19} /><span className="lbl">{logged ? "حساب من" : "ورود"}</span>{unread > 0 && <span className="ubadge" aria-label={`${unread} اثر تازه`}>{fa(unread)}</span>}</Link>
      </div>
    </header>
  );
}
