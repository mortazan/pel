// پیمایش «فقط داخل جعبه متن»: صفحه هرگز به سمت بخش متن نمی‌پرد
// و اگر جعبه در دید کاربر نباشد، اصلاً کاری نمی‌کند.
export function centerInBox(box: HTMLElement | null, sel: string) {
  if (!box) return;
  const el = box.querySelector<HTMLElement>(sel);
  if (!el) return;
  const r = box.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight || box.offsetParent === null) return;
  const er = el.getBoundingClientRect();
  const top = box.scrollTop + (er.top - r.top) - box.clientHeight / 2 + er.height / 2;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
}
