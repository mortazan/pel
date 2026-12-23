// Node به‌طور پیش‌فرض هر درخواستی را که دریافتش بیش از ۵ دقیقه طول بکشد قطع می‌کند (خطای ۴۰۸)،
// و آپلود فایل‌های بزرگ روی اینترنت کند معمولاً بیشتر طول می‌کشد. سقف به ۲۴ ساعت می‌رسد.
// این فایل پیش از server.js بارگذاری می‌شود (node -r ./upload-timeout.cjs server.js).
const http = require("node:http");
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function (...args) {
  this.requestTimeout = 24 * 60 * 60 * 1000;
  return listen.apply(this, args);
};

// اگر بازدیدکننده مستقیم (بدون Caddy) به Next وصل شود، X-Forwarded-For ارسالی خودش قابل اعتماد نیست.
// آن را با آدرس واقعی اتصال جایگزین می‌کنیم تا محدودیت درخواست در API با هدر جعلی دور زده نشود.
const internal = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^(::1$|f[cd])/i;
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (name, req, ...rest) {
  if (name === "request" || name === "upgrade") {
    const peer = req.socket.remoteAddress || "";
    if (!internal.test(peer)) req.headers["x-forwarded-for"] = peer.replace(/^::ffff:/, "");
  }
  return emit.call(this, name, req, ...rest);
};
