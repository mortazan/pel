"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";
import Library from "./Library";
import type { LibFile } from "./api";
import { KIND_FA } from "./api";

// پنجره انتخاب فایل از «مدیریت رسانه» (با امکان آپلود)
export function LibraryPicker({ accept, multiple, title, onPick, onClose }: {
  accept?: string[]; multiple?: boolean; title?: string; onPick: (files: LibFile[]) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    document.documentElement.classList.add("lib-noscroll");
    return () => document.documentElement.classList.remove("lib-noscroll");
  }, []);
  const label = title || (accept?.length === 1 ? `انتخاب ${KIND_FA[accept[0]]}` : "انتخاب فایل");
  return (
    <dialog ref={ref} className="lib-picker" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="lib-picker-h">
        <b><Icon name="image" size={19} />{label}</b>
        <small>از فایل‌های موجود انتخاب کنید یا فایل تازه آپلود کنید</small>
        <button type="button" className="ibtn" onClick={onClose} aria-label="بستن"><Icon name="close" size={19} /></button>
      </div>
      <Library mode="pick" accept={accept} multiple={multiple} onCancel={onClose} onPick={(f) => { onPick(f); onClose(); }} />
    </dialog>
  );
}

// دکمه «انتخاب از رسانه» که پنجره انتخاب را باز می‌کند
export function LibraryButton({ accept, multiple, onPick, label = "انتخاب از رسانه", className = "btn", disabled }: {
  accept?: string[]; multiple?: boolean; onPick: (files: LibFile[]) => void; label?: string; className?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}>
        <Icon name="folder" size={17} />{label}
      </button>
      {open && <LibraryPicker accept={accept} multiple={multiple} onPick={onPick} onClose={() => setOpen(false)} />}
    </>
  );
}
