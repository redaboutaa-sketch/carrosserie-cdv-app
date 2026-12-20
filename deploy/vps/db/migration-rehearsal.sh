#!/usr/bin/env bash
# Répétition complète de migrate-from-source.sh sur deux instances JETABLES :
#   source « Lovable Cloud simulée » (it, peuplée de données fictives) -> cible neuve (it2, migrations du dépôt).
set -euo pipefail
APP=/opt/carrosserie-cdv-app; REPO=${1:-$APP/work}; export PATH=$APP/tools/bun/bin:$PATH
WORK=$(mktemp -d $APP/.mr-XXXX)
. $APP/db/lib-disposable.sh
cleanup(){ IT=${SRC_IT:-}; IT_NAME=it; it_down; IT=${TGT_IT:-}; IT_NAME=it2; it_down; rm -rf "$WORK"; }
trap cleanup EXIT
IT_NAME=it IT_PORT=3111 IT_SUBNET=10.248.142.0/27; it_up; SRC_IT=$IT
DB_CONTAINER=cdvapp-it-db $APP/db/migrate.sh "$REPO" >/dev/null
docker exec -i cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q < $APP/db/bootstrap.sql
docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q -c "select setval('public.invoice_seq', 41)" >/dev/null
(cd "$REPO" && SUPABASE_IT_URL=http://127.0.0.1:3111 SUPABASE_IT_ANON_KEY=$(it_env ANON_KEY) SUPABASE_IT_SERVICE_KEY=$(it_env SERVICE_ROLE_KEY) \
  bunx vitest run src/test/selfhosted.integration.test.ts >/dev/null 2>&1) || { echo "données fictives KO"; exit 1; }
cat > "$WORK/source.env" <<ENV
SOURCE_DB_URL=postgresql://postgres:$(it_env POSTGRES_PASSWORD)@cdvapp-it-db:5432/postgres
SOURCE_URL=http://127.0.0.1:3111
SOURCE_SERVICE_KEY=$(it_env SERVICE_ROLE_KEY)
SOURCE_DOCKER_NETWORK=cdv-app-sb-it_default
ENV
chmod 600 "$WORK/source.env"
IT_NAME=it2 IT_PORT=3112 IT_SUBNET=10.248.143.0/27; it_up; TGT_IT=$IT
DB_CONTAINER=cdvapp-it2-db $APP/db/migrate.sh "$REPO" >/dev/null
docker exec -i cdvapp-it2-db psql -U postgres -h localhost -d postgres -X -q < $APP/db/bootstrap.sql
TARGET_DB=cdvapp-it2-db TARGET_URL=http://127.0.0.1:3112 TARGET_ENV=$IT/.env MIGRATION_OUT=$WORK/report \
  $APP/db/migrate-from-source.sh "$WORK/source.env" | tail -12
echo "--- deuxième exécution (doit être refusée, cible non vide) :"
TARGET_DB=cdvapp-it2-db TARGET_URL=http://127.0.0.1:3112 TARGET_ENV=$IT/.env MIGRATION_OUT=$WORK/report2 \
  $APP/db/migrate-from-source.sh "$WORK/source.env" | tail -1 || true
