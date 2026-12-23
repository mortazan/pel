"use client";

// انتخاب کاور لیست پخش از میان نمونه‌های آماده یا تصویر دلخواه؛ انتخاب همان لحظه ذخیره می‌شود
import { useEffect, useRef, useState } from "react";
import { aPut } from "@/lib/admin";
import { COVER_STYLES, ListArt } from "@/components/ListCard";
import ImagePicker from "./ImagePicker";
import { Notice } from "./ui";

type Props = {
  id: number; title: string; cover: string; style: string; covers: string[] | null;
  onSaved: (cover: string, style: string) => void; onClose: () => void;
};

export default function CoverPicker({ id, title, cover, style, covers, onSaved, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [cur, setCur] = useState({ cover, style });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  const images = (covers ?? []).filter(Boolean).length;

  async function save(next: { cover: string; style: string }) {
    setBusy(true); setErr("");
    const ok = await aPut(`/playlists/${id}/cover`, { cover_url: next.cover, cover_style: next.style });
    setBusy(false);
    if (!ok) { setErr("ذخیره کاور ناموفق بود؛ دوباره تلاش کنید."); return; }
    setCur(next);
    onSaved(next.cover, next.style);
  }

  return (
    <dialog ref={ref} className="cvp" onClose={onClose} aria-label={`کاور ${title}`} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="cvp-h">
        <h2>کاور «{title}»</h2>
        <button type="button" className="btn pri" onClick={() => ref.current?.close()}>تمام</button>
      </div>
      {images < 2 && <p className="muted">برای نمونه‌های تصویری، دست‌کم دو اثر منتشرشده کاوردار لازم است؛ نمونه‌های نوشتاری همیشه در دسترس‌اند.</p>}
      <div className="cvp-grid">
        {COVER_STYLES.map(([key, label], i) => {
          const on = !cur.cover && cur.style === key;
          return (
            <button key={key} type="button" className={`cvp-op ${on ? "on" : ""}`} aria-pressed={on} disabled={busy || (i > 0 && i < 4 && images < 2)} onClick={() => save({ cover: "", style: key })}>
              <ListArt covers={covers} id={id} style={key} title={title} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <ImagePicker label="یا تصویر دلخواه خودتان" value={cur.cover} onChange={(u) => save({ cover: u, style: cur.style })} />
      <Notice msg={err} ok={false} />
    </dialog>
  );
}
