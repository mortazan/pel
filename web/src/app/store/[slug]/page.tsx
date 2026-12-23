import { notFound } from "next/navigation";
import { apiGet } from "@/lib/server";
import BuyButton from "./BuyButton";

export const revalidate = 120;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = await apiGet<any>(`/products/${(await params).slug}`, 120);
  return { title: p?.title ?? "محصول" };
}

const META_FA: Record<string, string> = { format: "فرمت", size: "حجم", resolution: "ابعاد", software: "نرم‌افزار موردنیاز", license: "مجوز استفاده", updated: "آخرین بروزرسانی" };

export default async function Product({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await apiGet<any>(`/products/${slug}`, 120);
  if (!p) notFound();
  const meta = (p.meta ?? {}) as Record<string, unknown>;
  return (
    <div className="watch">
      <div>
        <div className="video g3" style={p.preview_url ? { backgroundImage: `url(${p.preview_url})`, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" } : undefined} />
        <h1 style={{ fontSize: 22, margin: "16px 0 4px" }}>{p.title}</h1>
        {Object.keys(meta).length > 0 && (
          <dl className="kv panel" style={{ marginTop: 12 }}>
            {Object.entries(meta).map(([k, v]) => <div key={k}><dt>{META_FA[k] ?? k}</dt><dd>{String(v)}</dd></div>)}
          </dl>
        )}
      </div>
      <aside className="panel" style={{ alignSelf: "start" }}>
        <b style={{ fontSize: 20 }}>{p.price > 0 ? `${Number(p.price).toLocaleString("fa-IR")} تومان` : "رایگان"}</b>
        <BuyButton id={p.id} slug={p.slug} price={Number(p.price)} />
      </aside>
    </div>
  );
}
