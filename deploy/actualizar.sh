#!/usr/bin/env bash
# Actualiza el programa en la nube SIN tocar los datos.
# Uso: sudo bash actualizar.sh /tmp/tienda.zip
set -euo pipefail

PKG="${1:-/tmp/tienda.zip}"
APP=/opt/tienda
APP_USER=tienda

if [ ! -f "$PKG" ]; then
  echo "No encuentro el paquete: $PKG"
  echo "Uso: sudo bash actualizar.sh /tmp/tienda.zip"
  exit 1
fi

echo "==> Descomprimiendo"
rm -rf /tmp/tienda-act
mkdir -p /tmp/tienda-act
unzip -q "$PKG" -d /tmp/tienda-act

echo "==> Copiando el codigo (los datos quedan igual)"
for p in server.js package.json src views public deploy LEEME.txt iniciar.bat; do
  if [ -e "/tmp/tienda-act/$p" ]; then
    rm -rf "$APP/$p"
    cp -r "/tmp/tienda-act/$p" "$APP/"
  fi
done

echo "==> Dependencias"
cd "$APP"
npm install --omit=dev --no-audit --no-fund
chown -R "$APP_USER:$APP_USER" "$APP"

echo "==> Reiniciando"
systemctl restart tienda
sleep 2
systemctl is-active tienda && echo "LISTO: el programa quedo actualizado." || { echo "ERROR: mira journalctl -u tienda -n 50"; exit 1; }
