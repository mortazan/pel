#!/usr/bin/env bash
# نصب و راه‌اندازی Plan3 روی Ubuntu / Debian
# مثال‌ها:
#   ./install.sh                                  # نصب محلی روی http://localhost:3000
#   ./install.sh --ip 203.0.113.10                # سرور بدون دامنه (HTTP)
#   ./install.sh --domain plan3.example.ir        # دامنه + HTTPS خودکار (Caddy)
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

DOMAIN=""; HOST_IP=""; ADMIN_EMAIL=""; ADMIN_PASSWORD=""
GOPROXY_URL=""; NPM_REG=""; DOCKER_MIRROR=""; APK_MIRROR=""
INSTALL_DOCKER=1; DRY=0; SKIP_CHECKS=0; CHECK_ONLY=0

c_i=$'\033[1;36m'; c_w=$'\033[1;33m'; c_e=$'\033[1;31m'; c_o=$'\033[1;32m'; c_0=$'\033[0m'
info() { printf '%s==>%s %s\n' "$c_i" "$c_0" "$*"; }
warn() { printf '%s!!%s  %s\n' "$c_w" "$c_0" "$*" >&2; }
ok()   { printf '%s✓%s   %s\n' "$c_o" "$c_0" "$*"; }
die()  { printf '%sخطا:%s %s\n' "$c_e" "$c_0" "$*" >&2; exit 1; }
trap 'die "اجرای اسکریپت در خط $LINENO متوقف شد."' ERR

usage() {
cat <<'EOF'
استفاده: ./install.sh [گزینه‌ها]

  --domain NAME         دامنه سایت؛ HTTPS خودکار با Caddy (DNS باید به این سرور اشاره کند)
  --ip ADDR             آدرس IP یا نام میزبان برای حالت بدون دامنه (پیش‌فرض: localhost)
  --admin-email EMAIL   ایمیل مدیر (پیش‌فرض: admin@<دامنه یا localhost>)
  --admin-password PW   رمز مدیر (حداقل ۱۰ نویسه از حروف، عدد و . _ - @ %)؛ پیش‌فرض تصادفی
  --goproxy URL         آینه GOPROXY برای شبکه‌های محدود
  --npm-registry URL    آینه npm
  --apk-mirror URL      آینه بسته‌های Alpine (معادل https://dl-cdn.alpinelinux.org/alpine)
  --docker-mirror URL   آینه Docker Hub (در /etc/docker/daemon.json ثبت می‌شود)
  --no-docker-install   Docker را نصب نکن (قبلاً نصب شده)
  --check               فقط پیش‌نیازها را بررسی کن (scripts/preflight.sh) و خارج شو
  --skip-checks         بررسی پیش‌نیازها را رد کن
  --dry-run             فقط فایل .env را بساز و خارج شو
  -h, --help            راهنما
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --ip) HOST_IP="${2:-}"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="${2:-}"; shift 2 ;;
    --goproxy) GOPROXY_URL="${2:-}"; shift 2 ;;
    --npm-registry) NPM_REG="${2:-}"; shift 2 ;;
    --apk-mirror) APK_MIRROR="${2:-}"; shift 2 ;;
    --check) CHECK_ONLY=1; shift ;;
    --skip-checks) SKIP_CHECKS=1; shift ;;
    --docker-mirror) DOCKER_MIRROR="${2:-}"; shift 2 ;;
    --no-docker-install) INSTALL_DOCKER=0; shift ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage; die "گزینه ناشناخته: $1" ;;
  esac
done

if [[ -n "$DOMAIN" && ! "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$ ]]; then die "دامنه نامعتبر است: $DOMAIN"; fi
if [[ -n "$ADMIN_PASSWORD" && ! "$ADMIN_PASSWORD" =~ ^[A-Za-z0-9._@%+-]{10,}$ ]]; then die "رمز مدیر باید حداقل ۱۰ نویسه و فقط شامل حروف انگلیسی، عدد و . _ - @ % + باشد."; fi
if [[ -n "$ADMIN_EMAIL" && ! "$ADMIN_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; then die "ایمیل مدیر نامعتبر است."; fi

if [[ $EUID -ne 0 ]]; then
  command -v sudo >/dev/null 2>&1 || die "این اسکریپت باید با root یا کاربری که sudo دارد اجرا شود."
  SUDO="sudo"
else
  SUDO=""
fi

rand() { head -c "$1" /dev/urandom | od -An -vtx1 | tr -d ' \n'; }

dc() {
  if docker info >/dev/null 2>&1; then docker compose "$@"; else $SUDO docker compose "$@"; fi
}

preflight() {
  [[ "$(uname -s)" == "Linux" ]] || die "فقط Linux پشتیبانی می‌شود."
  [[ -r /etc/os-release ]] || die "فایل /etc/os-release پیدا نشد."
  # shellcheck disable=SC1091
  . /etc/os-release
  case "${ID:-}" in ubuntu|debian) ;; *) warn "این اسکریپت برای Ubuntu/Debian نوشته شده است (سیستم شما: ${ID:-نامشخص}). نصب Docker را خودتان انجام دهید و --no-docker-install بزنید." ;; esac
  local mem disk
  mem=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
  disk=$(df -Pm . | awk 'NR==2{print $4}')
  (( mem >= 3500 )) || warn "حافظه ${mem}MB است؛ ساخت فرانت‌اند (Next.js) به حدود ۴ گیگابایت نیاز دارد. در صورت خطا Swap اضافه کنید."
  (( disk >= 15000 )) || warn "فضای آزاد دیسک ${disk}MB است؛ برای ایمیج‌ها و فایل‌های رسانه حداقل ۱۵ گیگابایت پیشنهاد می‌شود."
  if [[ -n "$DOMAIN" ]]; then
    for p in 80 443; do
      if ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]${p}$"; then warn "پورت $p از قبل در حال استفاده است (اگر مال Plan3 نیست، Caddy بالا نمی‌آید)."; fi
    done
  fi
}

install_docker() {
  if docker compose version >/dev/null 2>&1 || $SUDO docker compose version >/dev/null 2>&1; then ok "Docker و Compose از قبل نصب است."; return; fi
  (( INSTALL_DOCKER )) || die "Docker Compose نصب نیست و --no-docker-install داده شده است."
  info "نصب Docker Engine و Compose …"
  # shellcheck disable=SC1091
  . /etc/os-release
  export DEBIAN_FRONTEND=noninteractive
  $SUDO apt-get update -y
  $SUDO apt-get install -y ca-certificates curl gnupg
  local codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
  if [[ -n "$codename" ]] && $SUDO install -m 0755 -d /etc/apt/keyrings \
     && $SUDO curl -fsSL --max-time 30 "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc; then
    $SUDO chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${codename} stable" \
      | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
    if $SUDO apt-get update -y && $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; then
      ok "Docker از مخزن رسمی نصب شد."
    else
      warn "نصب از مخزن رسمی ناموفق بود؛ تلاش با بسته‌های مخزن توزیع …"
      $SUDO rm -f /etc/apt/sources.list.d/docker.list
      $SUDO apt-get update -y
      $SUDO apt-get install -y docker.io docker-compose-v2
    fi
  else
    warn "دسترسی به download.docker.com ممکن نیست؛ نصب از مخزن توزیع …"
    $SUDO apt-get install -y docker.io docker-compose-v2
  fi
  $SUDO systemctl enable --now docker
  docker compose version >/dev/null 2>&1 || $SUDO docker compose version >/dev/null 2>&1 || die "Docker Compose نصب نشد."
}

set_docker_mirror() {
  [[ -n "$DOCKER_MIRROR" ]] || return 0
  if [[ -s /etc/docker/daemon.json ]]; then
    warn "فایل /etc/docker/daemon.json از قبل وجود دارد؛ آینه را دستی در registry-mirrors اضافه کنید."
    return 0
  fi
  info "ثبت آینه Docker: $DOCKER_MIRROR"
  $SUDO mkdir -p /etc/docker
  printf '{\n  "registry-mirrors": ["%s"]\n}\n' "$DOCKER_MIRROR" | $SUDO tee /etc/docker/daemon.json >/dev/null
  $SUDO systemctl restart docker
}

write_env() {
  if [[ -f .env ]]; then ok "فایل .env از قبل وجود دارد و بدون تغییر می‌ماند."; return; fi
  info "ساخت فایل .env با رمزهای تصادفی …"
  local site hls cookie web_bind hls_bind profiles dev_otp host pgpw meili jwt gen_pw=0
  if [[ -n "$DOMAIN" ]]; then
    site="https://${DOMAIN}"; hls="${site}/hls"; cookie=1; web_bind="127.0.0.1"; hls_bind="127.0.0.1"; profiles="prod"; dev_otp=0
    host="$DOMAIN"
  else
    host="${HOST_IP:-localhost}"
    site="http://${host}:3000"; hls="http://${host}:8080"; cookie=""; web_bind="0.0.0.0"; hls_bind="0.0.0.0"; profiles=""; dev_otp=1
  fi
  [[ -n "$ADMIN_EMAIL" ]] || ADMIN_EMAIL="admin@${host}"
  [[ -n "$ADMIN_PASSWORD" ]] || { ADMIN_PASSWORD="$(rand 10)"; gen_pw=1; }
  pgpw="$(rand 16)"; meili="$(rand 16)"; jwt="$(rand 32)"
  umask 077
  cat > .env <<EOF
# ساخته‌شده توسط install.sh در $(date -Is). این فایل را منتشر نکنید.
POSTGRES_PASSWORD=${pgpw}
DATABASE_URL=postgres://plan3:${pgpw}@db:5432/plan3?sslmode=disable
REDIS_URL=redis://redis:6379/0
MEILI_URL=http://search:7700
MEILI_KEY=${meili}
ADDR=:8000
MEDIA_ROOT=/data/media
JWT_SECRET=${jwt}
JWT_HOURS=168
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASSWORD}

SITE_URL=${site}
PUBLIC_API_URL=${site}
API_URL=${site}
MEDIA_BASE_URL=${site}/media
LIVE_HLS_BASE=${hls}

DOMAIN=${DOMAIN}
COMPOSE_PROFILES=${profiles}
WEB_BIND=${web_bind}
HLS_BIND=${hls_bind}
COOKIE_SECURE=${cookie}
COOKIE_DOMAIN=

GOPROXY=${GOPROXY_URL:-https://proxy.golang.org,direct}
GOSUMDB=sum.golang.org
GO_VERSION=1.27
NPM_REGISTRY=${NPM_REG:-https://registry.npmjs.org/}
APK_MIRROR=${APK_MIRROR}

KAVENEGAR_KEY=
KAVENEGAR_TEMPLATE=login
DEV_OTP_LOG=${dev_otp}
ZARINPAL_MERCHANT=
ZARINPAL_SANDBOX=
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
AI_BASE_URL=
AI_API_KEY=
AI_MODEL=whisper-1
AI_CHAT_MODEL=gpt-4o-mini
AI_LANG=fa
EOF
  chmod 600 .env
  ok ".env ساخته شد."
  GENERATED_PW=$gen_pw
}

wait_for() {
  local url="$1" t="${2:-240}" i
  for ((i = 0; i < t; i += 3)); do
    curl -fsS -o /dev/null --max-time 5 "$url" 2>/dev/null && return 0
    sleep 3
  done
  return 1
}

open_firewall() {
  command -v ufw >/dev/null 2>&1 || return 0
  $SUDO ufw status 2>/dev/null | grep -q "Status: active" || return 0
  info "باز کردن پورت‌های لازم در ufw …"
  local ports=(1935/tcp)
  if [[ -n "$DOMAIN" ]]; then ports+=(80/tcp 443/tcp); else ports+=(3000/tcp 8080/tcp); fi
  for p in "${ports[@]}"; do $SUDO ufw allow "$p" >/dev/null; done
}

main() {
  GENERATED_PW=0
  if (( DRY )); then write_env; ok "حالت --dry-run: فقط .env ساخته شد."; exit 0; fi
  if (( CHECK_ONLY )); then
    local pf=() rc=0
    command -v docker >/dev/null 2>&1 || pf+=(--pre-install)
    [[ -z "$DOMAIN" ]] || pf+=(--domain "$DOMAIN")
    bash scripts/preflight.sh ${pf[@]+"${pf[@]}"} || rc=$?
    exit "$rc"
  fi
  if (( ! SKIP_CHECKS )); then
    info "بررسی پیش‌نیازها …"
    local pf=() rc=0
    command -v docker >/dev/null 2>&1 || pf+=(--pre-install)
    [[ -z "$DOMAIN" ]] || pf+=(--domain "$DOMAIN")
    bash scripts/preflight.sh ${pf[@]+"${pf[@]}"} || rc=$?
    if (( rc == 2 )); then die "پیش‌نیازها برآورده نیست. موارد بالا را رفع کنید یا با --skip-checks ادامه دهید."; fi
  fi
  preflight
  install_docker
  set_docker_mirror
  command -v curl >/dev/null 2>&1 || $SUDO apt-get install -y curl
  write_env

  info "ساخت ایمیج‌ها (بار اول چند دقیقه طول می‌کشد) …"
  dc build
  info "راه‌اندازی سرویس‌ها …"
  dc up -d
  open_firewall

  info "منتظر آماده شدن API …"
  if ! wait_for "http://127.0.0.1:8000/health" 240; then
    dc logs --tail=60 api || true
    die "API بالا نیامد. لاگ بالا را بررسی کنید (./plan3.sh logs api)."
  fi
  ok "API آماده است."
  info "منتظر آماده شدن وب‌سایت …"
  if ! wait_for "http://127.0.0.1:3000/" 180; then
    dc logs --tail=60 web || true
    die "وب‌سایت بالا نیامد (./plan3.sh logs web)."
  fi
  ok "وب‌سایت آماده است."

  # shellcheck disable=SC1091
  set -a; . ./.env; set +a
  echo
  echo "================ Plan3 نصب شد ================"
  echo "آدرس سایت      : ${SITE_URL}"
  echo "ورود مدیران     : ${SITE_URL}/login/email"
  echo "ایمیل مدیر      : ${ADMIN_EMAIL}"
  if [[ "${GENERATED_PW}" == "1" ]]; then echo "رمز مدیر        : ${ADMIN_PASSWORD}   (در فایل .env هم ذخیره شده)"; else echo "رمز مدیر        : در فایل .env"; fi
  echo "پخش زنده (OBS)  : rtmp://${DOMAIN:-${HOST_IP:-localhost}}/live  (کلید پخش در پنل مدیریت ← پخش زنده)"
  echo "مدیریت سرویس‌ها : ./plan3.sh help"
  echo "============================================="
  if [[ -z "${KAVENEGAR_KEY}" ]]; then warn "KAVENEGAR_KEY خالی است؛ کد ورود پیامکی فقط در لاگ API چاپ می‌شود (DEV_OTP_LOG=${DEV_OTP_LOG}). برای کاربران واقعی کلید را در .env بگذارید و ./plan3.sh restart بزنید."; fi
  if [[ -n "${DOMAIN}" ]]; then warn "گواهی HTTPS فقط وقتی صادر می‌شود که DNS دامنه به این سرور اشاره کند و پورت‌های 80 و 443 از بیرون باز باشند."; fi
}

main
