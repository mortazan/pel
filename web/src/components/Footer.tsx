import Link from "@/components/Link";

// پیوندهای پانویس در سه گروه؛ quickLinks برای سازگاری با کدهای قبلی همچنان صادر می‌شود
const groups: { id: string; title: string; links: { href: string; label: string }[] }[] = [
  { id: "f-people", title: "چهره‌ها", links: [
    { href: "/madahan", label: "مداحان" },
    { href: "/sokhanranan", label: "سخنرانان" },
    { href: "/poets", label: "شاعران" },
    { href: "/heyat-ha", label: "هیئت‌ها" },
  ] },
  { id: "f-browse", title: "آرشیو", links: [
    { href: "/speeches", label: "سخنرانی‌ها" },
    { href: "/styles", label: "سبک‌ها" },
    { href: "/events", label: "مناسبت‌ها" },
    { href: "/tags", label: "برچسب‌ها" },
    { href: "/collections", label: "مجموعه‌های موضوعی" },
  ] },
  { id: "f-more", title: "خدمات", links: [
    { href: "/for-you", label: "پیشنهاد برای شما" },
    { href: "/calendar", label: "تقویم و اوقات شرعی" },
    { href: "/radio", label: "رادیو" },
    { href: "/gallery", label: "گالری تصاویر" },
    { href: "/store", label: "فروشگاه فایل" },
  ] },
];

export const quickLinks = groups.flatMap((g) => g.links);

export default function Footer() {
  const year = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric" }).format(new Date());
  return (
    <footer className="foot" aria-labelledby="foot-brand">
      <div className="foot-in">
        <div className="foot-brand">
          <Link href="/" className="foot-logo" aria-label="پلان ۳، صفحه اصلی"><span aria-hidden>P۳</span></Link>
          <div>
            <h2 id="foot-brand">پلان ۳</h2>
            <p>آرشیو صوتی و تصویری مداحی، سخنرانی و نماهنگ همراه با متن همگام، پخش زنده و تقویم مناسبت‌ها.</p>
          </div>
        </div>
        {groups.map((g) => (
          <nav key={g.id} className="foot-col" aria-labelledby={g.id}>
            <h3 id={g.id}>{g.title}</h3>
            <ul>{g.links.map((l) => <li key={l.href}><Link href={l.href}>{l.label}</Link></li>)}</ul>
          </nav>
        ))}
      </div>
      <div className="foot-bar">
        <p>© {year} — تمامی حقوق این سایت متعلق به پلان ۳ می‌باشد.</p>
      </div>
    </footer>
  );
}
