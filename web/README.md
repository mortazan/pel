# Plan3 Web (Next.js 16)

```
cd web
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000
```
بک‌اند باید روی `NEXT_PUBLIC_API_URL` در دسترس باشد.

## ساختار
- `src/app` صفحه‌ها (App Router): خانه (ISR)، `/m/[slug]`، `/artists/[slug]`، `/categories/[slug]`، `/browse/[kind]`، `/search`، `/live`، `/live/[slug]`، `/reels`، `/library`، `/login`
- `src/components/PlayerProvider.tsx` پلیر صوتی سراسری (پخش بدون قطع هنگام تغییر صفحه، Media Session، تایمر خواب، ادامه پخش)
- `src/components/VideoPlayer.tsx` پلیر ویدئو/زنده با hls.js (کیفیت، سرعت، ادامه تماشا)
- `src/components/Lyrics.tsx` متن همگام با کلیک برای پرش
- `src/lib/server.ts` فراخوانی کش‌شده سمت سرور؛ `src/lib/client.ts` فراخوانی مرورگر با توکن

## هنوز انجام نشده
پلی‌لیست‌های کاربر (صفحه `/playlists/[id]`)، صفحه‌های فروشگاه، گالری، تقویم، رادیو، پنل مدیریت، Studio، PWA، کامنت‌ها و حالت روشن.
