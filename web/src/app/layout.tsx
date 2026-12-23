import type { Metadata, Viewport } from "next";
import "@fontsource-variable/vazirmatn";
import "./globals.css";
import "./redesign.css";
import "./theme.css";
import "./player-glass.css";
import "./v132.css";
import "./v133.css";
import "./v134.css";
import "./v135.css";
import "./light-auto.css";
import "./light.css";
import "./v136.css";
import "./v137.css";
import "./v138.css";
import "./v139.css";
import VisitTracker from "@/components/VisitTracker";
import PlayerProvider from "@/components/PlayerProvider";
import LibMeta from "@/components/LibMeta";
import Rail from "@/components/Rail";
import TopBar from "@/components/TopBar";
import AuthInit from "@/components/AuthInit";
import Footer from "@/components/Footer";
import SwRegister from "@/components/SwRegister";
import WatchQueue from "@/components/WatchQueue";
import BackToTop from "@/components/BackToTop";
import InterestTracker from "@/components/InterestTracker";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "Plan3 | آرشیو مداحی، سخنرانی و نماهنگ", template: "%s | Plan3" },
  description: "آرشیو صوتی و تصویری مداحی، سخنرانی و نماهنگ همراه با متن همگام، پخش زنده و تقویم مناسبت‌ها.",
  openGraph: { type: "website", locale: "fa_IR", siteName: "Plan3" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Plan3", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#07090d", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* تم انتخابی کاربر پیش از نقاشی صفحه اعمال می‌شود تا صفحه چشمک نزند */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("p3-theme");if(t!=="light"&&t!=="dark")t="dark";var d=document.documentElement;d.dataset.theme=t;d.style.colorScheme=t;}catch(e){}` }} />
      </head>
      <body>
        <AuthInit />
        <InterestTracker />
        <VisitTracker />
        <SwRegister />
        <LibMeta />
        <PlayerProvider>
          <div className="app">
            <Rail />
            <main className="main" id="top">
              <TopBar />
              {children}
              <Footer />
            </main>
          </div>
          <WatchQueue />
          <BackToTop />
        </PlayerProvider>
      </body>
    </html>
  );
}
