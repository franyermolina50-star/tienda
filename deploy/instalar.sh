#!/usr/bin/env bash
# =====================================================================
#  Instalador del Programa de Ropa en Ubuntu (Oracle Cloud / Google Cloud)
#  Uso:   sudo bash instalar.sh <dominio> [zona-horaria]
#  Ej.:   sudo bash instalar.sh ropamoda.duckdns.org America/Bogota
# =====================================================================
set -euo pipefail

DOMINIO="${1:-}"
ZONA="${2:-America/Bogota}"
APP_DIR="/opt/tienda"
APP_USER="tienda"
APP_PORT=3000
AQUI="$(cd "$(dirname "$0")" && pwd)"

if [ -z "$DOMINIO" ]; then
  echo "Falta el dominio."
  echo "Uso: sudo bash instalar.sh <dominio> [zona-horaria]"
  echo "Ej.: sudo bash instalar.sh ropamoda.duckdns.org America/Bogota"
  exit 1
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta con sudo:  sudo bash instalar.sh $DOMINIO"
  exit 1
fi
if [ ! -f "$AQUI/Caddyfile" ] || [ ! -f "$AQUI/tienda.service" ]; then
  echo "Faltan archivos junto a instalar.sh (Caddyfile, tienda.service)."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo ""
echo "  ================================================"
echo "   Instalando el Programa de Ropa en la nube"
echo "   Dominio: $DOMINIO"
echo "  ================================================"
echo ""

echo "==> 1/9 Paquetes basicos"
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg unzip zip sqlite3 fail2ban unattended-upgrades jq
systemctl enable --now fail2ban >/dev/null 2>&1 || true

echo "==> 2/9 Zona horaria $ZONA"
timedatectl set-timezone "$ZONA" || true

echo "==> 3/9 Node.js 24"
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -qq nodejs
fi
echo "    node $(node -v)  ·  npm $(npm -v)"

echo "==> 4/9 Caddy (HTTPS gratis automatico)"
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
fi
echo "    $(caddy version | head -1)"

echo "==> 5/9 Puertos 80 y 443 (las imagenes de Oracle los traen bloqueados)"
for p in 80 443; do
  if ! iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null; then
    iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT
  fi
done
apt-get install -y -qq iptables-persistent >/dev/null 2>&1 || true
mkdir -p /etc/iptables
if ! netfilter-persistent save >/dev/null 2>&1; then
  iptables-save > /etc/iptables/rules.v4
fi

echo "==> 6/9 Usuario y carpetas del programa"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR/data" "$APP_DIR/backups" /var/backups/tienda
if [ ! -f "$APP_DIR/server.js" ]; then
  echo ""
  echo "No encuentro el programa en $APP_DIR."
  echo "Primero sube el archivo con subir.ps1 (desde tu PC) y vuelve a ejecutar este instalador."
  exit 1
fi

echo "==> 7/9 Dependencias del programa"
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "==> 8/9 Servicio (arranca solo y se reinicia si falla)"
cat > /etc/tienda.env <<EOF
PORT=$APP_PORT
TRUST_PROXY=1
COOKIE_SEGURA=1
URL_PUBLICA=https://$DOMINIO
EOF
chmod 600 /etc/tienda.env
cp "$AQUI/tienda.service" /etc/systemd/system/tienda.service
cp "$AQUI/respaldo.sh" /usr/local/bin/tienda-respaldo.sh
chmod +x /usr/local/bin/tienda-respaldo.sh
cat > /etc/cron.d/tienda-respaldo <<'CRON'
# Respaldo diario de datos (base + fotos), conserva 30 dias
17 3 * * * root /usr/local/bin/tienda-respaldo.sh >> /var/log/tienda-respaldo.log 2>&1
CRON
systemctl daemon-reload
systemctl enable --now tienda

echo "==> 9/9 HTTPS con Caddy"
sed "s|{DOMINIO}|$DOMINIO|g" "$AQUI/Caddyfile" > /etc/caddy/Caddyfile
chown caddy:caddy /etc/caddy/Caddyfile 2>/dev/null || true
systemctl enable --now caddy
systemctl reload caddy 2>/dev/null || systemctl restart caddy

echo ""
echo "  ================================================"
echo "   LISTO. Verificando..."
echo "  ================================================"
sleep 3
systemctl is-active tienda >/dev/null && echo "  · Programa:       corriendo" || echo "  · Programa:       ERROR (mira: journalctl -u tienda -n 50)"
systemctl is-active caddy  >/dev/null && echo "  · HTTPS (Caddy):  corriendo" || echo "  · HTTPS (Caddy):  ERROR (mira: journalctl -u caddy -n 50)"
echo ""
echo "  IMPORTANTE:"
if [[ "$DOMINIO" == *sslip.io* ]]; then
  echo "  1. La dirección $DOMINIO ya funciona sola: apunta a tu IP."
else
  echo "  1. En duckdns.org pon tu IP publica en $DOMINIO"
  echo "     (la IP la ves en la consola de Oracle Cloud)."
fi
echo "  2. Abre en el celular:  https://$DOMINIO"
echo "  3. Crea tu PIN y empieza a registrar."
echo ""
echo "  Comandos utiles:"
echo "    Ver el programa:   sudo journalctl -u tienda -f"
echo "    Reiniciar:         sudo systemctl restart tienda"
echo "    Respaldos:         /var/backups/tienda"
echo ""
