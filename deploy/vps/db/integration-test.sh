#!/usr/bin/env bash
# Tests d'intégration sur une instance Supabase JETABLE (détruite à la fin, même en cas d'échec).
# Ne touche jamais l'instance cdv-app-supabase ni ses volumes. KEEP=1 conserve l'instance pour diagnostic.
set -euo pipefail
. /opt/carrosserie-cdv-app/db/lib-disposable.sh
REPO=${1:-$APP/work}; export PATH=$APP/tools/bun/bin:$PATH
[[ "${KEEP:-0}" == 1 ]] || trap it_down EXIT
it_up
DB_CONTAINER=cdvapp-it-db "$APP/db/migrate.sh" "$REPO" | tail -1
docker exec -i cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q -v ON_ERROR_STOP=1 < "$APP/db/bootstrap.sql"
docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q -c "select setval('public.invoice_seq', 41)" >/dev/null
cd "$REPO"
SUPABASE_IT_URL=http://127.0.0.1:3111 SUPABASE_IT_INVOICE_SEQ_START=41 \
SUPABASE_IT_ANON_KEY=$(it_env ANON_KEY) SUPABASE_IT_SERVICE_KEY=$(it_env SERVICE_ROLE_KEY) \
  bunx vitest run src/test/selfhosted.integration.test.ts src/test/rbac.integration.test.ts src/test/inspections.integration.test.ts src/test/workshop.integration.test.ts src/test/quality.integration.test.ts --no-file-parallelism
[[ "${KEEP:-0}" == 1 ]] && echo "KEEP=1 : instance conservée dans $IT (nettoyage : source db/lib-disposable.sh; IT=$IT it_down)" || true
