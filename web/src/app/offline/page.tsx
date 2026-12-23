export const metadata = { title: "آفلاین", robots: { index: false } };

export default function Offline() {
  return (
    <section className="hero" style={{ marginTop: 40 }}>
      <h1>اتصال اینترنت برقرار نیست</h1>
      <p className="muted">پخش و جست‌وجو به اینترنت نیاز دارند. اتصال خود را بررسی کنید و دوباره تلاش کنید.</p>
    </section>
  );
}
