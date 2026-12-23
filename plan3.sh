#!/usr/bin/env bash
# مدیریت روزمره Plan3
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
[[ -f .env ]] || { echo "فایل .env پیدا نشد؛ ابتدا ./install.sh را اجرا کنید." >&2; exit 1; }

dc() { if docker info >/dev/null 2>&1; then docker compose "$@"; else sudo docker compose "$@"; fi; }
dk() { if docker info >/dev/null 2>&1; then docker "$@"; else sudo docker "$@"; fi; }
envv() { grep -E "^$1=" .env | head -1 | cut -d= -f2-; }

help() {
cat <<'EOF'
استفاده: ./plan3.sh <دستور>

  status              وضعیت سرویس‌ها
  doctor              بررسی سلامت API، وب‌سایت و دیتابیس
  logs [سرویس]        لاگ زنده (api, worker, web, db, search, srs, caddy)
  start | stop        روشن / خاموش کردن (داده‌ها حفظ می‌شوند)
  restart [سرویس]    راه‌اندازی دوباره (بعد از تغییر .env)
  update              ساخت دوباره ایمیج‌ها و اعمال کد جدید
  backup              پشتیبان دیتابیس و فایل‌های رسانه در backups/
  restore FILE.sql.gz بازیابی دیتابیس از پشتیبان
  reset               حذف کامل سرویس‌ها و تمام داده‌ها (خطرناک)
EOF
}

doctor() {
  local bad=0
  chk() { if curl -fsS -o /dev/null --max-time 8 "$2"; then echo "✓ $1"; else echo "✗ $1 ($2)"; bad=1; fi; }
  chk "API" http://127.0.0.1:8000/health
  chk "وب‌سایت" http://127.0.0.1:3000/
  if dc exec -T db pg_isready -U plan3 -d plan3 >/dev/null 2>&1; then echo "✓ PostgreSQL"; else echo "✗ PostgreSQL"; bad=1; fi
  if [[ "$(dc exec -T redis redis-cli ping 2>/dev/null | tr -d '\r')" == "PONG" ]]; then echo "✓ Redis"; else echo "✗ Redis"; bad=1; fi
  local free; free=$(df -Pm . | awk 'NR==2{print $4}'); echo "فضای آزاد دیسک: ${free}MB"
  return $bad
}

backup() {
  mkdir -p backups
  local ts; ts=$(date +%Y%m%d-%H%M%S)
  echo "پشتیبان دیتابیس …"
  dc exec -T db pg_dump -U plan3 -d plan3 --no-owner | gzip > "backups/db-${ts}.sql.gz"
  echo "پشتیبان فایل‌های رسانه (ممکن است طول بکشد) …"
  dk run --rm -v plan3_media:/data:ro -v "$PWD/backups:/b" alpine tar czf "/b/media-${ts}.tar.gz" -C /data .
  chmod 600 backups/*-"${ts}"*
  ls -lh backups/*-"${ts}"*
  echo "فایل .env را هم جداگانه و امن نگه دارید؛ پشتیبان آن را شامل نمی‌شود."
}

restore() {
  local f="${1:-}"; [[ -f "$f" ]] || { echo "مسیر فایل .sql.gz را بدهید." >&2; exit 1; }
  read -r -p "دیتابیس فعلی جایگزین می‌شود. برای ادامه RESTORE را تایپ کنید: " a
  [[ "$a" == "RESTORE" ]] || { echo "لغو شد."; exit 1; }
  dc stop api worker
  dc exec -T db psql -U plan3 -d postgres -c "DROP DATABASE IF EXISTS plan3;" -c "CREATE DATABASE plan3 OWNER plan3;"
  gunzip -c "$f" | dc exec -T db psql -U plan3 -d plan3 -v ON_ERROR_STOP=1 >/dev/null
  dc start api worker
  echo "بازیابی انجام شد."
}

reset_all() {
  read -r -p "تمام سرویس‌ها و داده‌ها (دیتابیس، رسانه، ایندکس) حذف می‌شوند. برای ادامه DELETE را تایپ کنید: " a
  [[ "$a" == "DELETE" ]] || { echo "لغو شد."; exit 1; }
  dc --profile prod down -v
}

case "${1:-help}" in
  status) dc --profile prod ps ;;
  doctor) doctor ;;
  logs) shift; dc logs -f --tail=100 "$@" ;;
  start) dc up -d ;;
  stop) dc stop ;;
  restart) shift; if [[ $# -gt 0 ]]; then dc up -d --force-recreate "$@"; else dc up -d --force-recreate; fi ;;
  update) dc build && dc up -d && (dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile 2>/dev/null || dc restart caddy) ;;
  backup) backup ;;
  restore) shift; restore "${1:-}" ;;
  reset) reset_all ;;
  help|-h|--help) help ;;
  *) help; exit 1 ;;
esac
