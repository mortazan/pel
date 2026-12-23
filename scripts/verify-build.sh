#!/usr/bin/env bash
# بررسی ساخت و کامپایل: Go (vet، تست، build) و وب (tsc، next build). اگر ابزار نصب نباشد، از Docker استفاده می‌کند.
# اجرا:  ./scripts/verify-build.sh          (ابزارهای محلی)
#        ./scripts/verify-build.sh --docker (فقط ساخت ایمیج‌ها)
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
run() { echo; echo "== $*"; "$@" || { echo "✗ ناموفق: $*"; fail=1; return 1; }; }

if [ "${1:-}" = "--docker" ]; then
  run docker compose build api worker web
  [ $fail -eq 0 ] && echo "✓ ایمیج‌ها ساخته شدند" || echo "✗ خطا در ساخت؛ خروجی بالا را بررسی کنید"
  exit $fail
fi

if command -v go >/dev/null 2>&1; then
  pushd backend >/dev/null
  run go mod tidy
  run go vet ./...
  run go test ./...
  run go build ./...
  popd >/dev/null
else
  echo "Go نصب نیست؛ برای بک‌اند از  ./scripts/verify-build.sh --docker  استفاده کنید."
fi

if command -v npm >/dev/null 2>&1; then
  pushd web >/dev/null
  run npm install --no-audit --no-fund
  run npx tsc --noEmit
  run npm run build
  popd >/dev/null
else
  echo "Node/npm نصب نیست؛ برای وب از  ./scripts/verify-build.sh --docker  استفاده کنید."
fi

echo
[ $fail -eq 0 ] && echo "✓ همه مراحل گذشت" || echo "✗ دست‌کم یک مرحله ناموفق بود (بالا را ببینید)"
exit $fail
