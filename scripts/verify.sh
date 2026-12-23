#!/usr/bin/env bash
# بررسی سریع سلامت سایت بعد از نصب یا به‌روزرسانی.
# استفاده: ./scripts/verify.sh [آدرس پایه، پیش‌فرض http://localhost:3000]
BASE="${1:-http://localhost:3000}"
fail=0
chk() { # نام، مسیر، الگوی لازم در پاسخ (اختیاری)
  local out code
  out=$(curl -sS -m 20 -w '\n%{http_code}' "$BASE$2" 2>&1); code=${out##*$'\n'}; out=${out%$'\n'*}
  if [ "$code" = "200" ] && { [ -z "$3" ] || echo "$out" | grep -q "$3"; }; then printf 'PASS  %-28s %s\n' "$1" "$2"
  else printf 'FAIL  %-28s %s (کد %s)\n' "$1" "$2" "$code"; fail=1; fi
}
chk "صفحه اصلی"            "/"
chk "API خانه"             "/api/home"
chk "فهرست آثار"           "/api/media?limit=5" "items"
chk "برچسب‌ها (API)"       "/api/tags"
chk "صفحه برچسب‌ها"        "/tags"
chk "جست‌وجو"              "/api/search?q=a&limit=3"
chk "پیشنهاد جست‌وجو"      "/api/search/suggest?q=ab"
chk "دسته‌بندی‌ها"         "/api/categories"
echo
[ $fail = 0 ] && echo "همه بررسی‌ها موفق بود." || echo "حداقل یک بررسی ناموفق بود؛ لاگ را ببینید: ./plan3.sh logs api"
exit $fail
