"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientFetch, isAuthed, refreshSession } from "@/lib/client";

export default function BuyButton({ id, slug, price }: { id: number; slug: string; price: number }) {
  const router = useRouter();
  const [owned, setOwned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    refreshSession().then(async (ok) => {
      if (!ok) return;
      const d = await clientFetch<{ slug: string }[]>("/me/purchases");
      setOwned(!!d?.some((x) => x.slug === slug));
    });
  }, [slug]);

  async function buy() {
    if (!isAuthed()) { router.push(`/login?next=${encodeURIComponent(`/store/${slug}`)}`); return; }
    setBusy(true); setErr("");
    const r = await clientFetch<{ free?: boolean; pay_url?: string }>("/me/pay", { method: "POST", body: JSON.stringify({ kind: "product", ref_id: id }) });
    setBusy(false);
    if (r?.free) { setOwned(true); return; }
    if (r?.pay_url) { window.location.href = r.pay_url; return; }
    setErr("شروع پرداخت ناموفق بود. کمی بعد دوباره تلاش کنید.");
  }

  const dl = `/api/me/products/${slug}/download`;
  if (owned || price === 0 && owned) return <a className="btn pri" href={dl} style={{ justifyContent: "center" }}>دریافت فایل</a>;
  return (
    <>
      <button className="btn pri" onClick={buy} disabled={busy} style={{ justifyContent: "center" }}>{busy ? "در حال انتقال…" : price > 0 ? "خرید و پرداخت" : "دریافت رایگان"}</button>
      {err && <p role="alert" style={{ color: "#ff8a8d" }}>{err}</p>}
    </>
  );
}
