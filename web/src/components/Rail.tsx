"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon from "./Icon";

const items: { href: string; icon: string; label: string; desk?: boolean }[] = [
  { href: "/", icon: "home", label: "خانه" },
  { href: "/live", desk: true, icon: "live", label: "پخش زنده" },
  { href: "/browse/video", icon: "video", label: "ویدئو" },
  { href: "/browse/audio", icon: "audio", label: "صوت" },
  { href: "/speeches", desk: true, icon: "mic", label: "سخنرانی" },
  { href: "/reels", icon: "reels", label: "ریلز" },
  { href: "/subscriptions", desk: true, icon: "bell", label: "اشتراک‌ها" },
  { href: "/library", icon: "lib", label: "کتابخانه" },
];

export default function Rail() {
  const path = usePathname();
  return (
    <nav className="rail" aria-label="ناوبری اصلی">
      <Link href="/" className="logo" aria-label="Plan3"><span>P۳</span></Link>
      <div className="rail-items">
        {items.map((i) => {
          const on = i.href === "/" ? path === "/" : path.startsWith(i.href);
          return (
            <Link key={i.href} href={i.href} className={`rb ${on ? "on" : ""} ${i.icon === "live" ? "is-live" : ""} ${i.desk ? "desk" : ""}`} aria-current={on ? "page" : undefined}>
              <Icon name={i.icon} size={22} /><span>{i.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
