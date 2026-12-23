"use client";

import { ReactNode, useState } from "react";

// جعبه توضیحات باز‌شونده؛ در حالت بسته سه خط اول را نشان می‌دهد
export default function Description({ meta, text, children }: { meta: ReactNode; text?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const long = (text?.length ?? 0) > 160 || !!children;
  return (
    <div className={`desc2 ${open ? "open" : ""}`}>
      <div className="desc2-m">{meta}</div>
      {text && <p className="desc2-t">{text}</p>}
      {open && children}
      {long && <button className="desc2-b" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "نمایش کمتر" : "بیشتر…"}</button>}
    </div>
  );
}
