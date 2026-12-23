"use client";

import { useEffect } from "react";
import Icon from "@/components/Icon";
import Comments from "@/components/Comments";
import type { Reel } from "./ReelsFeed";

// پنل نظرات ریلز: در دسکتاپ کنار ریلز باز می‌شود (ریلز به کنار می‌رود) و در موبایل از پایین بالا می‌آید.
// نظرها نظرهای «اثر کامل» همین ریلز هستند و با عوض‌شدن ریلز فعال، خودکار عوض می‌شوند.
export default function ReelComments({ reel, onClose }: { reel: Reel; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <>
      <button className="reel-cm-scrim" aria-label="بستن نظرات" onClick={onClose} />
      <aside className="reel-cm" aria-label="نظرات">
        <header>
          <span><b>نظرات</b><small>{reel.media_title}</small></span>
          <button aria-label="بستن" onClick={onClose}><Icon name="close" size={22} /></button>
        </header>
        <div className="reel-cm-b"><Comments key={reel.media_slug} slug={reel.media_slug} mediaId={Number(reel.media_id)} /></div>
      </aside>
    </>
  );
}
