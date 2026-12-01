#!/bin/sh
# Nightly Postgres dump. Cron example (02:30 daily):
#   30 2 * * * cd /opt/irongrid-pos && ./deploy/backup.sh >> backups/backup.log 2>&1
# Restore: gunzip -c backups/<file>.sql.gz | docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
set -eu
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
mkdir -p backups
out="backups/${POSTGRES_DB}-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists | gzip > "$out"
find backups -name '*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) wrote $out"
