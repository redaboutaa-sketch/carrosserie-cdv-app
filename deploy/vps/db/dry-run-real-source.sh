#!/usr/bin/env bash
# « Première migration » : copie de la source RÉELLE (lecture seule) vers une instance JETABLE, comparaisons, rapport,
# puis destruction de l'instance. Ne touche ni la source ni l'instance de production cdv-app-supabase.
# Usage: dry-run-real-source.sh [<source.env>] [<repo>]   (rapport conservé dans logs/dry-run-<date>/)
set -euo pipefail
APP=/opt/carrosserie-cdv-app; CONF=${1:-$APP/shared/source.env}; REPO=${2:-$APP/work}
. $APP/db/lib-disposable.sh; IT_NAME=it2 IT_PORT=3112 IT_SUBNET=10.248.143.0/27
trap it_down EXIT; it_up
DB_CONTAINER=cdvapp-it2-db $APP/db/migrate.sh "$REPO" >/dev/null
docker exec -i cdvapp-it2-db psql -U postgres -h localhost -d postgres -X -q < $APP/db/bootstrap.sql
TARGET_DB=cdvapp-it2-db TARGET_URL=http://127.0.0.1:3112 TARGET_ENV=$IT/.env MIGRATION_OUT=$APP/logs/dry-run-$(date +%Y%m%d-%H%M%S) \
  $APP/db/migrate-from-source.sh "$CONF"
