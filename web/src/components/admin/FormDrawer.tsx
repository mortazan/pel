"use client";

// پنل کشویی افزودن/ویرایش: پیش‌فرض بسته است و با کلید «افزودن» یا کلید ویرایش هر ردیف باز می‌شود.
import { ReactNode, useEffect, useRef } from "react";
import Icon from "@/components/Icon";

type Props = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  // عنوان حالت باز؛ مثلاً «مداح جدید» یا «ویرایش «...»»
  title: string;
  // متن کلید باز کردن؛ مثلاً «افزودن مداح»
  addLabel: string;
  editing?: boolean;
  hint?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
};

export default function FormDrawer({ open, onOpen, onClose, title, addLabel, editing, hint, extra, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // با باز شدن برای ویرایش، کشو در دید قرار می‌گیرد
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    return () => clearTimeout(t);
  }, [open, title]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);

  return (
    <div ref={box} className={`fdw ${open ? "open" : ""} ${editing ? "edit" : ""}`}>
      <div className="fdw-bar">
        <button type="button" className="fdw-add" aria-expanded={open} onClick={open ? onClose : onOpen}>
          <span className="fdw-ic"><Icon name={open ? "close" : editing ? "edit" : "plus"} size={16} /></span>
          <span>{open ? title : addLabel}</span>
          <svg className="fdw-chev" viewBox="0 0 24 24" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
        </button>
        {extra && <div className="fdw-extra">{extra}</div>}
      </div>
      <div className="fdw-body" aria-hidden={!open}>
        <div className="fdw-in">
          {open && (
            <section className="panel fdw-panel">
              {hint && <p className="muted fdw-hint">{hint}</p>}
              {children}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
