import Link from "@/components/Link";

export default function NotFound() {
  return (
    <section className="hero">
      <h1>صفحه پیدا نشد</h1>
      <p className="muted">ممکن است آدرس تغییر کرده یا اثر حذف شده باشد.</p>
      <div><Link href="/" className="btn pri">بازگشت به خانه</Link></div>
    </section>
  );
}
