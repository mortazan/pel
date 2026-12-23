// آواتار کانال: تصویر یا حرف اول نام روی پس‌زمینه رنگی (ثابت برای هر شناسه)
export default function Avatar({ name, src, id = 0, size = 48 }: { name: string; src?: string; id?: number; size?: number }) {
  return (
    <span
      className={`avatar g${(id % 5) + 1}`}
      style={{ width: size, height: size, fontSize: size * 0.42, ...(src ? { backgroundImage: `url(${src})` } : {}) }}
      aria-hidden
    >
      {!src && (name.trim()[0] ?? "؟")}
    </span>
  );
}
