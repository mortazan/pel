"use client";

// فهرست قابل جابه‌جایی: کشیدن دستگیره با ماوس یا انگشت، و دکمه‌های «ابتدا / بالا / پایین»
import { ReactNode, useEffect, useRef, useState } from "react";
import Icon from "./Icon";

type Props<T> = {
  items: T[];
  idOf: (t: T) => number;
  onReorder: (next: T[]) => void;
  render: (t: T, index: number) => ReactNode;
  // دکمه‌های اضافه هر ردیف (مثلاً حذف)
  extra?: (t: T) => ReactNode;
  disabled?: boolean;
};

const moveTo = <T,>(a: T[], from: number, to: number) => {
  const b = a.slice();
  const [x] = b.splice(from, 1);
  b.splice(to, 0, x);
  return b;
};

export default function SortList<T>({ items, idOf, onReorder, render, extra, disabled = false }: Props<T>) {
  const [list, setList] = useState(items);
  const [drag, setDrag] = useState<number | null>(null);
  const cur = useRef(items);
  const box = useRef<HTMLOListElement>(null);
  const stop = useRef<() => void>(() => {});
  useEffect(() => { setList(items); cur.current = items; }, [items]);
  useEffect(() => () => stop.current(), []);

  const commit = (next: T[]) => { cur.current = next; setList(next); onReorder(next); };

  function start(e: React.PointerEvent, id: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    setDrag(id);
    const before = cur.current.map(idOf).join();
    let x = e.clientX, y = e.clientY, raf = 0;
    const place = () => {
      const row = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-sort]");
      if (!row || !box.current?.contains(row)) return;
      // جایگاه ردیف زیر نشانگر ملاک است، نه شناسه آن؛ تا پیش از بازترسیم صفحه ترتیب رفت‌وبرگشت نکند
      const from = cur.current.findIndex((t) => idOf(t) === id);
      const to = Array.prototype.indexOf.call(box.current.children, row);
      if (from < 0 || to < 0 || from === to) return;
      cur.current = moveTo(cur.current, from, to);
      setList(cur.current);
    };
    // نزدیک لبه‌های صفحه، خودکار اسکرول می‌شود
    const tick = () => {
      const d = y < 90 ? -12 : y > window.innerHeight - 130 ? 12 : 0;
      if (d) { window.scrollBy({ top: d, behavior: "instant" }); place(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; place(); };
    const end = () => {
      stop.current();
      setDrag(null);
      if (cur.current.map(idOf).join() !== before) onReorder(cur.current);
    };
    stop.current = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stop.current = () => {};
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  return (
    <ol className="sortl" ref={box}>
      {list.map((t, i) => {
        const id = idOf(t);
        return (
          <li key={id} data-sort={id} className={drag === id ? "dragging" : ""}>
            {!disabled && (
              <button type="button" className="grip" aria-label="کشیدن برای جابه‌جایی" title="بکشید و جابه‌جا کنید" onPointerDown={(e) => start(e, id)}
                onKeyDown={(e) => {
                  const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                  if (d && i + d >= 0 && i + d < list.length) { e.preventDefault(); commit(moveTo(list, i, i + d)); }
                }}><Icon name="grip" size={18} /></button>
            )}
            <span className="sort-n">{(i + 1).toLocaleString("fa-IR")}</span>
            <div className="sort-body">{render(t, i)}</div>
            <div className="sort-act">
              {!disabled && (
                <>
                  <button type="button" aria-label="انتقال به ابتدا" title="به ابتدا" disabled={i === 0} onClick={() => commit(moveTo(list, i, 0))}><Icon name="top" size={16} /></button>
                  <button type="button" aria-label="بالا" title="بالا" disabled={i === 0} onClick={() => commit(moveTo(list, i, i - 1))}><Icon name="chevup" size={16} /></button>
                  <button type="button" aria-label="پایین" title="پایین" disabled={i === list.length - 1} onClick={() => commit(moveTo(list, i, i + 1))}><Icon name="chevdown" size={16} /></button>
                </>
              )}
              {extra?.(t)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
