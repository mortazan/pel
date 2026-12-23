#!/usr/bin/env bash
# بررسی پیش‌نیازهای نصب Plan3 (بدون نیاز به root و بدون تغییر در سیستم)
#   ./scripts/preflight.sh                 # بررسی کامل (پس از نصب Docker)
#   ./scripts/preflight.sh --pre-install   # قبل از نصب Docker (بررسی Docker را رد می‌کند)
#   ./scripts/preflight.sh --domain plan3.example.ir
# کد خروج: ۰ = آماده، ۱ = فقط هشدار، ۲ = مشکل جدی
set -u
PRE_INSTALL=0; DOMAIN=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --pre-install) PRE_INSTALL=1; shift ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    *) shift ;;
  esac
done

R=$'\033[1;31m'; Y=$'\033[1;33m'; G=$'\033[1;32m'; C=$'\033[0m'
FAIL=0; WARN=0; HINTS=()
ok()   { printf '%s✓%s %s\n' "$G" "$C" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$C" "$*"; WARN=$((WARN+1)); }
bad()  { printf '%s✗%s %s\n' "$R" "$C" "$*"; FAIL=$((FAIL+1)); }
hint() { HINTS+=("$*"); }

echo "== سیستم‌عامل و سخت‌افزار =="
if [[ "$(uname -s)" != "Linux" ]]; then bad "فقط Linux پشتیبانی می‌شود."; fi
if [[ -r /etc/os-release ]]; then
  . /etc/os-release
  case "${ID:-}" in
    ubuntu) ok "Ubuntu ${VERSION_ID:-?}" ;;
    debian) ok "Debian ${VERSION_ID:-?}" ;;
    *) warn "توزیع ${ID:-نامشخص} آزمایش‌نشده است؛ نصب Docker را خودتان انجام دهید (--no-docker-install)." ;;
  esac
fi
case "$(uname -m)" in
  x86_64|aarch64|arm64) ok "معماری $(uname -m)" ;;
  *) bad "معماری $(uname -m) پشتیبانی نمی‌شود (فقط x86_64 و arm64)." ;;
esac

cores=$(nproc 2>/dev/null || echo 1)
if (( cores >= 4 )); then ok "${cores} هسته CPU"; elif (( cores >= 2 )); then warn "${cores} هسته CPU؛ ساخت ایمیج‌ها و پردازش ویدئو کند خواهد بود (پیشنهاد: ۴ هسته)."; else bad "فقط ${cores} هسته CPU؛ حداقل ۲ لازم است."; fi

mem=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
swap=$(awk '/SwapTotal/{print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
if (( mem >= 7500 )); then ok "حافظه ${mem}MB"
elif (( mem + swap >= 3800 )); then warn "حافظه ${mem}MB (+ Swap ${swap}MB)؛ برای ساخت Next.js حدود ۴ گیگابایت لازم است. پیشنهاد: ۸ گیگابایت."
else bad "حافظه ${mem}MB و Swap ${swap}MB کافی نیست؛ حداقل ۴ گیگابایت (با Swap) لازم است."; hint "افزودن Swap: sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile"; fi

free=$(df -Pm . | awk 'NR==2{print int($4/1024)}')
if (( free >= 40 )); then ok "فضای آزاد ${free}GB"; elif (( free >= 15 )); then warn "فضای آزاد ${free}GB؛ ایمیج‌ها حدود ۴ گیگابایت می‌گیرند و بقیه برای رسانه است (پیشنهاد: ۴۰ گیگابایت یا بیشتر روی SSD)."; else bad "فضای آزاد ${free}GB کافی نیست (حداقل ۱۵ گیگابایت)."; fi

echo; echo "== ابزارها =="
command -v curl >/dev/null 2>&1 && ok "curl" || warn "curl نصب نیست (install.sh خودکار نصبش می‌کند)."
command -v ss >/dev/null 2>&1 && ok "ss" || warn "ss نصب نیست (بسته iproute2)."
if [[ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" == "yes" ]]; then ok "ساعت سیستم همگام است"; else warn "همگام‌سازی ساعت (NTP) تأیید نشد؛ ساعت اشتباه باعث خطای گواهی HTTPS و توکن می‌شود."; fi

if (( PRE_INSTALL )); then
  echo "(بررسی Docker تا بعد از نصب رد شد)"
else
  if docker compose version >/dev/null 2>&1; then ok "Docker Compose: $(docker compose version --short 2>/dev/null)"
  elif sudo -n docker compose version >/dev/null 2>&1; then ok "Docker Compose (با sudo)"
  else bad "Docker Compose نصب نیست؛ ./install.sh آن را نصب می‌کند."; fi
fi

echo; echo "== پورت‌ها =="
busy() { ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$1$"; }
for p in 3000 8000 1935 8080; do busy "$p" && warn "پورت $p از قبل در حال استفاده است (اگر مال Plan3 نیست، تداخل پیش می‌آید)." || ok "پورت $p آزاد است"; done
if [[ -n "$DOMAIN" ]]; then for p in 80 443; do busy "$p" && warn "پورت $p در حال استفاده است؛ Caddy به آن نیاز دارد." || ok "پورت $p آزاد است"; done; fi

echo; echo "== دسترسی شبکه (خروجی) =="
chk() { # نام نشانی کد‌های_قابل‌قبول [پیشنهاد]
  local name="$1" url="$2" okre="$3" h="${4:-}" code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url" 2>/dev/null || true)
  if [[ "$code" =~ $okre ]]; then ok "$name ($code)"; else warn "$name در دسترس نیست (کد ${code:-000})"; [[ -n "$h" ]] && hint "$h"; fi
}
if command -v curl >/dev/null 2>&1; then
  chk "Docker Hub"        "https://registry-1.docker.io/v2/"        '^(200|401)$' "Docker Hub: ./install.sh --docker-mirror https://MIRROR"
  chk "Docker apt"        "https://download.docker.com/linux/ubuntu/gpg" '^2' "مخزن Docker: اسکریپت خودکار به بسته‌های توزیع برمی‌گردد (docker.io)"
  chk "Go modules"        "https://proxy.golang.org/github.com/go-chi/chi/@v/list" '^2' "ماژول‌های Go: ./install.sh --goproxy https://GOPROXY,direct"
  chk "npm"               "https://registry.npmjs.org/next"         '^2' "npm: ./install.sh --npm-registry https://NPM-MIRROR/"
  chk "Alpine packages"   "https://dl-cdn.alpinelinux.org/alpine/v3.20/main/x86_64/APKINDEX.tar.gz" '^2' "بسته‌های Alpine: ./install.sh --apk-mirror https://MIRROR/alpine"
  chk "Aladhan (اوقات شرعی)" "https://api.aladhan.com/v1/status"     '^(2|3|4)' "اوقات شرعی از Aladhan می‌آید؛ بدون دسترسی، آن بخش خطا می‌دهد."
  if [[ -n "$DOMAIN" ]]; then
    chk "Let's Encrypt"   "https://acme-v02.api.letsencrypt.org/directory" '^2' "برای HTTPS خودکار، دسترسی به Let's Encrypt لازم است."
  fi
fi

if [[ -n "$DOMAIN" ]]; then
  echo; echo "== دامنه =="
  ips=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ')
  mine=$(hostname -I 2>/dev/null)
  if [[ -z "$ips" ]]; then bad "دامنه $DOMAIN هنوز resolve نمی‌شود؛ رکورد A را به IP این سرور بدهید."
  else ok "$DOMAIN → ${ips}"; [[ " $mine " == *" ${ips%% *} "* ]] || warn "IP دامنه روی این سرور دیده نمی‌شود (پشت NAT یا CDN است؟). برای صدور گواهی باید به همین سرور برسد."; fi
fi

echo
if (( ${#HINTS[@]} )); then echo "راهنمای رفع:"; printf '  - %s\n' "${HINTS[@]}"; echo; fi
if (( FAIL > 0 )); then printf '%sنتیجه: %d مشکل جدی و %d هشدار%s\n' "$R" "$FAIL" "$WARN" "$C"; exit 2
elif (( WARN > 0 )); then printf '%sنتیجه: آماده با %d هشدار%s\n' "$Y" "$WARN" "$C"; exit 1
else printf '%sنتیجه: همه چیز آماده است%s\n' "$G" "$C"; exit 0; fi
