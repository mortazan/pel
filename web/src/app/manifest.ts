import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Plan3 | آرشیو مداحی، سخنرانی و نماهنگ",
    short_name: "Plan3",
    description: "آرشیو صوتی و تصویری همراه با متن همگام، پخش زنده و تقویم مناسبت‌ها",
    lang: "fa",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0d1214",
    theme_color: "#0d1214",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "تقویم و اوقات شرعی", url: "/calendar" },
      { name: "کتابخانه من", url: "/library" },
      { name: "پخش زنده", url: "/live" },
    ],
  };
}
