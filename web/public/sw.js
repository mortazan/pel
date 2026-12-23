// Service Worker ساده: فقط فایل‌های ثابت و صفحه آفلاین را کش می‌کند.
// API، رسانه، پخش زنده و پنل مدیریت و صفحه‌های شخصی هرگز کش نمی‌شوند.
const V = "plan3-v2";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(V).then((c) => c.add("/offline")).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET" || r.headers.has("range")) return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  if (/^\/(api|media|hls|admin)(\/|$)/.test(u.pathname)) return;

  if (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/icons/")) {
    e.respondWith(
      caches.match(r).then((hit) => hit || fetch(r).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(V).then((c) => c.put(r, copy)); }
        return res;
      }))
    );
    return;
  }
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).catch(() => caches.match("/offline")));
  }
});

// ---------- اعلان وب ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  const title = String(d.title || "Plan3").slice(0, 100);
  const opts = {
    body: String(d.body || "").slice(0, 200),
    icon: d.icon || "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: d.tag || "plan3",
    dir: "rtl",
    lang: "fa",
    data: { url: typeof d.url === "string" ? d.url : "/" },
  };
  if (d.image) opts.image = d.image;
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  let target = new URL("/", self.location.origin);
  try {
    const u = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin);
    if (u.origin === self.location.origin) target = u; // فقط مسیرهای داخل سایت
  } catch (_) {}
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url === target.href && "focus" in c) return c.focus();
      }
      for (const c of list) {
        if ("navigate" in c && "focus" in c) return c.navigate(target.href).then((w) => w && w.focus());
      }
      return clients.openWindow(target.href);
    })
  );
});
