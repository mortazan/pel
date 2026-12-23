import Link from "@/components/Link";
import { apiGet } from "@/lib/server";

export const revalidate = 120;
export const metadata = { title: "فروشگاه فایل‌های گرافیکی", description: "فایل لایه‌باز، کاور، تایپوگرافی و بسته‌های مناسبتی" };

type P = { id: number; slug: string; title: string; kind: string; price: number; preview_url?: string };

export default async function Store() {
  const list = (await apiGet<P[]>("/products", 120)) ?? [];
  return (
    <>
      <div className="sec"><h2>فروشگاه فایل‌های گرافیکی</h2></div>
      {list.length === 0 && <p className="muted">هنوز محصولی ثبت نشده است.</p>}
      <div className="row">
        {list.map((p) => (
          <Link key={p.id} href={`/store/${p.slug}`} className="card">
            <div className={`th g${(p.id % 5) + 1}`} style={p.preview_url ? { backgroundImage: `url(${p.preview_url})` } : undefined}><span className="kind">{p.kind}</span></div>
            <h3>{p.title}</h3>
            <small>{p.price > 0 ? `${p.price.toLocaleString("fa-IR")} تومان` : "رایگان"}</small>
          </Link>
        ))}
      </div>
    </>
  );
}
