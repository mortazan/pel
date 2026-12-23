"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clientFetch, isAuthed, refreshSession } from "@/lib/client";
import { enablePush, pushSupported } from "@/lib/push";

export type FollowType = "artist" | "poet" | "hayat" | "topic" | "style" | "occasion" | "channel";
type T = FollowType;
const DISMISS = "p3_push_prompt_until";

export default function FollowButton({ type, id, next }: { type: T; id: number; next: string }) {
  const router = useRouter();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    refreshSession().then(async (ok) => {
      if (!ok) return;
      const d = await clientFetch<{ target_type: string; target_id: number }[]>("/me/follows");
      setOn(!!d?.some((f) => f.target_type === type && Number(f.target_id) === id));
    });
  }, [type, id]);

  async function toggle() {
    if (!isAuthed()) { router.push(`/login?next=${encodeURIComponent(next)}`); return; }
    setBusy(true);
    const r = await clientFetch(`/follow/${type}/${id}`, { method: on ? "DELETE" : "POST" });
    setBusy(false);
    if (!r) return;
    setOn(!on);
    // بعد از اولین دنبال کردن، یک بار پیشنهاد فعال‌سازی اعلان (اگر هنوز تصمیمی نگرفته)
    if (!on && pushSupported() && Notification.permission === "default" && Number(localStorage.getItem(DISMISS) ?? 0) < Date.now()) setAsk(true);
  }

  return (
    <span className="follow-wrap">
      <button className={`btn ${on ? "" : "pri"}`} onClick={toggle} disabled={busy} aria-pressed={on}>{on ? "دنبال می‌کنید ✓" : "دنبال کردن"}</button>
      {ask && (
        <span className="follow-ask" role="dialog" aria-label="فعال‌سازی اعلان">
          <b>{type === "channel" ? "از شروع پخش زنده باخبر شوم؟" : "از آثار تازه‌اش باخبر شوم؟"}</b>
          <span className="row-btns">
            <button className="btn pri" onClick={async () => { const r = await enablePush(); setNote(r.ok ? "اعلان فعال شد." : r.error ?? ""); setAsk(false); }}>فعال‌سازی اعلان</button>
            <button className="btn" onClick={() => { localStorage.setItem(DISMISS, String(Date.now() + 30 * 864e5)); setAsk(false); }}>الان نه</button>
          </span>
        </span>
      )}
      {note && <small role="status" className="muted"> {note}</small>}
    </span>
  );
}
