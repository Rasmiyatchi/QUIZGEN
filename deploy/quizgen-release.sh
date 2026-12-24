#!/bin/bash
# QUIZGEN versiyasini chiqarish va qaytarish. setup.sh uni /usr/local/sbin/quizgen-release qilib o'rnatadi.
#
#   quizgen-release deploy <nom>     /opt/quizgen/incoming/<nom>.tar.gz ni chiqaradi, ishlamasa o'zi qaytaradi
#   quizgen-release rollback [nom]   oldingi (yoki ko'rsatilgan) versiyaga qaytadi
#   quizgen-release list             serverdagi versiyalar
#
# Bu skript chiqargan matn GitHub'da ochiq ko'rinadi: bu yerga log yoki .env mazmuni chiqarilmaydi.
set -euo pipefail

ROOT=/opt/quizgen
ENV_FILE=/etc/quizgen/.env
DATA=/var/lib/quizgen
KEEP=3
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

say() { echo "[quizgen] $*"; }
die() { echo "[quizgen] XATO: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "root kerak: sudo quizgen-release ..."

valid_name() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || die "versiya nomi noto'g'ri"; }
link_name() { if [ -L "$ROOT/$1" ]; then basename "$(readlink "$ROOT/$1")"; fi; }
releases() { find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%T@ %f\n' | sort -rn | cut -d' ' -f2; } # yangisi birinchi
# Havola bir zumda almashadi: orada "current" yo'q bo'lib qolmaydi
point() { ln -sfn "releases/$2" "$ROOT/.$1.new" && mv -Tf "$ROOT/.$1.new" "$ROOT/$1"; }

port() { local p; p=$(sed -n 's/^PORT=\([0-9]\+\).*/\1/p' "$ENV_FILE" | tail -1); echo "${p:-3000}"; }
restarts() { systemctl show quizgen -p NRestarts --value; }
healthy() {
  local url end=$((SECONDS + 40)) before
  before=$(restarts) # systemctl restart bu hisobni nolga tushirmaydi
  url="http://127.0.0.1:$(port)/api/health"
  while [ "$SECONDS" -lt "$end" ]; do
    if curl -fsS -m 3 "$url" 2>/dev/null | grep -q '"ok":true'; then return 0; fi
    # Yonib-o'chib turibdi: 40 soniyani kutib, saytni o'chiq ushlab turishdan foyda yo'q
    [ $(($(restarts) - before)) -lt 3 ] || return 1
    sleep 1
  done
  return 1
}

switch_to() { # <yangi> : ishga tushsa 0
  local old; old=$(link_name current)
  if [ -n "$old" ] && [ "$old" != "$1" ]; then point previous "$old"; fi
  point current "$1"
  systemctl restart quizgen
  healthy
}

prune() {
  local cur prev name n=0
  cur=$(link_name current); prev=$(link_name previous)
  while read -r name; do
    n=$((n + 1))
    if [ "$name" = "$cur" ] || [ "$name" = "$prev" ] || [ "$n" -le "$KEEP" ]; then continue; fi
    rm -rf "${ROOT:?}/releases/$name"
  done < <(releases)
}

deploy() {
  valid_name "$1"
  local name=$1 dir="$ROOT/releases/$1" old old_previous free
  archive="$ROOT/incoming/$1.tar.gz" tmp="$ROOT/releases/.$1.tmp" # trap uchun local emas
  [ -f "$archive" ] || die "$archive topilmadi"
  [ ! -e "$dir" ] || die "$name allaqachon bor. Unga qaytish: quizgen-release rollback $name"
  free=$(df --output=avail -m "$ROOT" | tail -1)
  [ "$free" -ge 1024 ] || die "diskda ${free} MB bo'sh, kamida 1024 MB kerak (docs/RUNBOOK.md, \"Disk to'lganda\")"

  say "$name: paketlar o'rnatilmoqda"
  trap 'rm -rf "$tmp" "$archive"' EXIT # natija qanday bo'lmasin, vaqtinchalik fayllar qolmaydi
  rm -rf "$tmp"; install -d -o deploy -g deploy "$tmp"
  # Arxiv va paketlar root emas, deploy nomidan ochiladi. Paketlarning o'rnatish skriptlari ishlatilmaydi.
  runuser -u deploy -- tar -xzf "$archive" -C "$tmp" --no-same-owner
  for f in dist/server.js dist/extract.worker.js dist/nightly-backup.js dist/index.html package.json package-lock.json; do
    [ -f "$tmp/$f" ] || die "arxivda $f yo'q"
  done
  # Protsessor bitta: o'rnatish past ustunlikda ketadi, sayt sekinlashmaydi
  systemd-run --quiet --wait --pipe --collect --uid=deploy --gid=deploy -p WorkingDirectory="$tmp" -p CPUWeight=10 -p IOWeight=10 -E HOME=/home/deploy \
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error </dev/null
  chown -R root:root "$tmp"; chmod -R u=rwX,go=rX "$tmp"
  mv "$tmp" "$dir"

  if [ -f "$DATA/quizgen.db" ]; then
    say "chiqarishdan oldin zaxira"
    (cd "$dir" && runuser -u quizgen -- env DATA_DIR="$DATA" DOTENV_CONFIG_PATH="$ENV_FILE" DOTENV_CONFIG_QUIET=true NODE_ENV=production \
      node dist/nightly-backup.js --local >/dev/null 2>&1) || { rm -rf "$dir"; die "zaxira olinmadi, versiya almashtirilmadi. Sababi: sudo systemctl start quizgen-backup; journalctl -u quizgen-backup"; }
  fi

  old=$(link_name current); old_previous=$(link_name previous)
  say "ishga tushirilmoqda"
  if switch_to "$name"; then
    systemctl start quizgen-backup.timer
    prune
    say "TAYYOR: $name"
    return
  fi
  if [ -z "$old" ]; then
    die "$name ishga tushmadi, qaytadigan oldingi versiya yo'q. Sababi: sudo journalctl -u quizgen -n 50"
  fi
  say "$name ishga tushmadi, $old ga qaytarilmoqda"
  point current "$old"
  systemctl restart quizgen
  healthy || die "$old ham javob bermayapti. Serverga kiring: sudo journalctl -u quizgen -n 50"
  if [ -n "$old_previous" ]; then point previous "$old_previous"; else rm -f "$ROOT/previous"; fi
  rm -rf "$dir"
  die "$name chiqarilmadi, sayt $old bilan ishlayapti. Sababi: sudo journalctl -u quizgen --since '10 min ago'"
}

rollback() {
  local name=${1:-$(link_name previous)}
  [ -n "$name" ] || die "oldingi versiya yo'q"
  valid_name "$name"
  [ -d "$ROOT/releases/$name" ] || die "$name serverda yo'q (quizgen-release list)"
  [ "$name" != "$(link_name current)" ] || die "$name hozir ham ishlab turibdi"
  say "$name ga qaytarilmoqda"
  switch_to "$name" || die "$name javob bermayapti: sudo journalctl -u quizgen -n 50"
  say "TAYYOR: $name"
}

list() {
  local cur prev name mark
  cur=$(link_name current); prev=$(link_name previous)
  while read -r name; do
    mark=""
    if [ "$name" = "$cur" ]; then mark=" <- ishlayapti"; elif [ "$name" = "$prev" ]; then mark=" <- oldingi"; fi
    echo "$name$mark"
  done < <(releases)
}

exec 9>/run/quizgen-release.lock
flock -n 9 || die "boshqa chiqarish ketyapti"
case "${1:-}" in
  deploy) [ $# -eq 2 ] || die "nom kerak: quizgen-release deploy <nom>"; deploy "$2" ;;
  rollback) rollback "${2:-}" ;;
  list) list ;;
  *) die "buyruq: deploy <nom> | rollback [nom] | list" ;;
esac
