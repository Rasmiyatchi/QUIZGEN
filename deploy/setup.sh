#!/bin/bash
# QUIZGEN serverini tayyorlaydi (Ubuntu 24.04, 1 vCPU, 1 GB RAM). Qayta ishga tushirsa ham buzilmaydi:
# bor .env, sertifikat, ma'lumot va versiyalarga tegmaydi.
#
#   sudo bash deploy/setup.sh test.uz siz@pochta.uz     birinchi marta
#   sudo bash deploy/setup.sh                           keyin (domen .env dagi APP_URL dan olinadi)
#
# To'liq tartib: docs/RUNBOOK.md
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE=/etc/quizgen/.env
ROOT=/opt/quizgen
DATA=/var/lib/quizgen
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a

step() { echo; echo "== $*"; }
note() { echo "   $*"; }
die() { echo "XATO: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "root kerak: sudo bash deploy/setup.sh ..."
# shellcheck disable=SC1091
. /etc/os-release
[ "${ID:-}-${VERSION_ID:-}" = ubuntu-24.04 ] || die "bu skript Ubuntu 24.04 uchun, serverda: ${PRETTY_NAME:-boshqa tizim}"

# .env dan qiymat o'qiydi (Windows'dan kelgan \r va qo'shtirnoqsiz)
env_get() { [ -f "$ENV_FILE" ] || return 0; sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d "\r\"'" | sed 's/[[:space:]]*$//'; }

EMAIL="${2:-}"
DOMAIN="${1:-}"
CURRENT_URL="$(env_get APP_URL)"
CURRENT_DOMAIN="$(echo "$CURRENT_URL" | sed -E 's#^https://##; s#[/:].*$##')"
if [ -n "$CURRENT_DOMAIN" ]; then
  [ -z "$DOMAIN" ] || [ "$DOMAIN" = "$CURRENT_DOMAIN" ] || die "$ENV_FILE da domen $CURRENT_DOMAIN. Almashtirish uchun avval APP_URL ni o'zgartiring."
  DOMAIN="$CURRENT_DOMAIN"
fi
[ -n "$DOMAIN" ] || die "domenni yozing: sudo bash deploy/setup.sh test.uz siz@pochta.uz"
[[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die "domen noto'g'ri: $DOMAIN (https:// siz, kichik harflar bilan)"

step "Paketlar"
apt-get update -q
apt-get install -yq ca-certificates curl gnupg openssl sudo tzdata nginx certbot ufw fail2ban python3-systemd logrotate

step "Node.js 22"
if ! node -v 2>/dev/null | grep -q '^v22\.'; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
  rm -f /etc/apt/sources.list.d/nodesource.list # eski shakl yangi yozuv bilan to'qnashadi
  cat > /etc/apt/sources.list.d/nodesource.sources <<SRC
Types: deb
URIs: https://deb.nodesource.com/node_22.x
Suites: nodistro
Components: main
Architectures: $(dpkg --print-architecture)
Signed-By: /usr/share/keyrings/nodesource.gpg
SRC
  apt-get update -q
  apt-get install -yq nodejs
fi
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a === 22 && b >= 13 ? 0 : 1)' || die "Node 22.13 yoki yangirog'i kerak, serverda: $(node -v)"
note "$(node -v)"

step "Swap (2 GB)"
if systemd-detect-virt -cq; then
  note "konteyner: swap'ni asosiy mashina boshqaradi, o'tkazib yuborildi"
elif [ -n "$(swapon --show --noheadings)" ]; then
  note "swap bor"
else
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  # Swap faqat xotira tugaganda ishlatilsin
  echo 'vm.swappiness=10' > /etc/sysctl.d/90-quizgen.conf
  sysctl -q -p /etc/sysctl.d/90-quizgen.conf
fi

step "Foydalanuvchilar va papkalar"
id quizgen >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin quizgen # sayt shu nomdan ishlaydi
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy                            # GitHub shu nomdan kiradi
install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
[ -f /home/deploy/.ssh/authorized_keys ] || install -o deploy -g deploy -m 600 /dev/null /home/deploy/.ssh/authorized_keys
install -d -m 755 "$ROOT" "$ROOT/releases"
install -d -o deploy -g deploy -m 750 "$ROOT/incoming"
install -d -o quizgen -g quizgen -m 750 "$DATA"
install -d -o root -g quizgen -m 750 /etc/quizgen

step "Sozlamalar ($ENV_FILE)"
EXAMPLE="$HERE/../.env.example"
[ -f "$EXAMPLE" ] || die "$EXAMPLE yo'q: deploy/ papkasi va .env.example ni birga ko'chiring"
if [ ! -f "$ENV_FILE" ]; then
  umask 077
  tr -d '\r' < "$EXAMPLE" | while IFS= read -r line; do
    case "$line" in
      APP_URL=*) echo "APP_URL=https://$DOMAIN" ;;
      JWT_SECRET=*) echo "JWT_SECRET=$(openssl rand -hex 32)" ;;
      JWT_REFRESH_SECRET=*) echo "JWT_REFRESH_SECRET=$(openssl rand -hex 32)" ;;
      TELEGRAM_WEBHOOK_SECRET=*) echo "TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 32)" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done > "$ENV_FILE.new"
  mv "$ENV_FILE.new" "$ENV_FILE"
  umask 022
  note "yaratildi, maxfiy kalitlar tasodifiy yozildi"
else
  note "bor, o'zgartirilmadi"
  for name in $(tr -d '\r' < "$EXAMPLE" | sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p'); do
    grep -q "^#\? \?$name=" "$ENV_FILE" || note "yangi sozlama bor, .env ga qo'shing: $name (izohi .env.example da)"
  done
fi
chown root:quizgen "$ENV_FILE"
chmod 640 "$ENV_FILE"

step "Xizmatlar"
unit_changed=0
cmp -s "$HERE/quizgen.service" /etc/systemd/system/quizgen.service || unit_changed=1
install -m 644 "$HERE/quizgen.service" "$HERE/quizgen-backup.service" "$HERE/quizgen-backup.timer" /etc/systemd/system/
install -m 755 "$HERE/quizgen-release.sh" /usr/local/sbin/quizgen-release
# deploy foydalanuvchisi root nomidan faqat shu bitta skriptni ishlata oladi
echo 'deploy ALL=(root) NOPASSWD: /usr/local/sbin/quizgen-release' > /etc/sudoers.d/quizgen.new
visudo -cqf /etc/sudoers.d/quizgen.new || die "sudoers yozuvi noto'g'ri"
chmod 440 /etc/sudoers.d/quizgen.new
mv /etc/sudoers.d/quizgen.new /etc/sudoers.d/quizgen
install -D -m 644 "$HERE/journald.conf" /etc/systemd/journald.conf.d/quizgen.conf
systemctl restart systemd-journald
systemctl daemon-reload
systemctl enable -q quizgen
systemctl enable -q --now quizgen-backup.timer
if [ -e "$ROOT/current" ] && { [ "$unit_changed" = 1 ] || ! systemctl is-active -q quizgen; }; then systemctl restart quizgen; fi
# nginx loglari: Ubuntu'ning /etc/logrotate.d/nginx sozlamasi (har kuni, 14 ta), sayt loglari: journald (200 MB)
systemctl enable -q --now logrotate.timer

step "Himoya devori va fail2ban"
# SSH porti 22 bo'lmasa ham o'zingizni tashqarida qoldirmang
ssh_ports="22 $(sshd -T 2>/dev/null | awk '$1 == "port" {print $2}') $(echo "${SSH_CONNECTION:-}" | awk '{print $4}')"
for p in $(echo "$ssh_ports" | tr ' ' '\n' | sort -un); do ufw allow "$p/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw --force enable >/dev/null
install -m 644 "$HERE/fail2ban.conf" /etc/fail2ban/jail.d/quizgen.local
systemctl enable -q fail2ban
systemctl restart fail2ban
note "ochiq portlar: $(ufw status | awk '/ALLOW/ && !/v6/ {printf "%s ", $1}')"

step "nginx va HTTPS"
SITE=/etc/nginx/sites-available/quizgen
CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
PORT="$(env_get PORT)"
MAX_MB="$(env_get MAX_UPLOAD_MB)"
PORT="${PORT:-3000}"
MAX_MB="${MAX_MB:-5}"
[[ "$PORT" =~ ^[0-9]+$ && "$MAX_MB" =~ ^[0-9]+$ ]] || die ".env da PORT va MAX_UPLOAD_MB butun son bo'lishi kerak"
# Sozlama xato chiqsa eskisi qaytariladi: sayt to'xtab qolmaydi
nginx_apply() {
  if [ -f "$SITE" ]; then cp "$SITE" "$SITE.old"; fi
  sed -e "s/__DOMAIN__/$DOMAIN/g" -e "s/__PORT__/$PORT/g" -e "s/__MAX_MB__/$MAX_MB/g" -e "s/__BODY_MB__/$((MAX_MB + 1))/g" "$HERE/$1" > "$SITE"
  ln -sfn "$SITE" /etc/nginx/sites-enabled/quizgen
  rm -f /etc/nginx/sites-enabled/default
  if ! nginx -tq; then
    if [ -f "$SITE.old" ]; then mv "$SITE.old" "$SITE"; else rm -f "$SITE" /etc/nginx/sites-enabled/quizgen; fi
    die "nginx sozlamasi xato, eskisi qaytarildi"
  fi
  rm -f "$SITE.old"
  systemctl enable -q --now nginx
  systemctl reload nginx
}
install -d -m 755 /var/www/certbot
if [ -n "$EMAIL" ]; then contact=(-m "$EMAIL"); else contact=(--register-unsafely-without-email); fi
get_cert() {
  # shellcheck disable=SC2086 # CERTBOT_ARGS ataylab bo'linadi (masalan "--staging")
  certbot certonly --webroot -w /var/www/certbot "$@" -n --agree-tos "${contact[@]}" \
    --deploy-hook "systemctl reload nginx" ${CERTBOT_ARGS:-}
}
# Nom shu serverga qaraganmi: tasodifiy fayl qo'yib, uni shu nom orqali so'raydi (certbot ham shunday tekshiradi)
reaches_here() {
  local dir=/var/www/certbot/.well-known/acme-challenge key answer
  key="quizgen-$(openssl rand -hex 16)"
  install -d -m 755 "$dir"
  echo "$key" > "$dir/$key"
  answer="$(curl -fs --max-time 10 "http://$1/.well-known/acme-challenge/$key" || true)"
  rm -f "$dir/$key"
  [ "$answer" = "$key" ]
}
if [ ! -f "$CERT" ]; then
  nginx_apply nginx-http.conf
  get_cert -d "$DOMAIN" ||
    die "sertifikat olinmadi, sababi yuqorida. Ko'pincha $DOMAIN DNS yozuvi hali shu serverga qaramagan bo'ladi. Tuzatib, skriptni qayta ishga tushiring: qolgan hamma narsa tayyor."
fi
nginx_apply nginx.conf
systemctl enable -q --now certbot.timer
# www qo'shilmasa ham sayt ishlayveradi: certbot xatosida bor sertifikat o'zgarmaydi
WWW="www.$DOMAIN"
if [[ "$(openssl x509 -in "$CERT" -noout -ext subjectAltName)" == *"DNS:$WWW"* ]]; then
  reaches_here "$WWW" || note "DIQQAT: $WWW sertifikatda bor, lekin endi shu serverga qaramaydi. DNS yozuvini qaytaring, aks holda sertifikat yangilanmaydi."
elif ! reaches_here "$WWW"; then
  note "$WWW shu serverga qaramagan, o'tkazib yuborildi"
elif get_cert --cert-name "$DOMAIN" --expand -d "$DOMAIN" -d "$WWW"; then
  systemctl reload nginx
  note "$WWW sertifikatga qo'shildi"
else
  note "DIQQAT: $WWW sertifikatga qo'shilmadi, sababi yuqorida. https://$DOMAIN ishlayveradi."
fi

step "Tayyor: https://$DOMAIN"
for name in TELEGRAM_BOT_TOKEN TELEGRAM_BOT_USERNAME ADMIN_TELEGRAM_IDS BACKUP_CHAT_ID GEMINI_API_KEY; do
  [ -n "$(env_get $name)" ] || note "bo'sh: $name (sudo nano $ENV_FILE, keyin sudo systemctl restart quizgen)"
done
[ -s /home/deploy/.ssh/authorized_keys ] || note "GitHub kaliti qo'shilmagan: /home/deploy/.ssh/authorized_keys (docs/RUNBOOK.md)"
[ -e "$ROOT/current" ] || note "sayt hali chiqarilmagan: GitHub -> Actions -> Serverga chiqarish"
