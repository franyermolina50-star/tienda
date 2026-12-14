#!/usr/bin/env bash
# Respaldo diario automatico (lo corre el cron a las 3:17 a.m.)
# Guarda base de datos + fotos en /var/backups/tienda y conserva 30 dias.
set -euo pipefail

APP=/opt/tienda
DESTINO=/var/backups/tienda
mkdir -p "$DESTINO"

# Copia consistente de SQLite (cierra el registro de escritura antes de copiar)
if [ -f "$APP/data/tienda.db" ]; then
  sqlite3 "$APP/data/tienda.db" 'PRAGMA wal_checkpoint(TRUNCATE);' >/dev/null 2>&1 || true
fi

TAR="$DESTINO/tienda-$(date +%Y%m%d-%H%M).tar.gz"
tar -czf "$TAR" -C "$APP" data

# Conservar solo los 30 respaldos mas recientes
ls -1t "$DESTINO"/tienda-*.tar.gz 2>/dev/null | tail -n +31 | xargs -r rm -f || true

echo "$(date '+%F %T') respaldo OK -> $TAR ($(du -h "$TAR" | cut -f1))"
