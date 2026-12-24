#!/usr/bin/env bash
# Test réel de restauration, entièrement sur des instances JETABLES (jamais la production) :
#  A) instance neuve + migrations + données fictives (tests d'intégration + utilisateur de contrôle + fichiers)
#  B) sauvegarde de A avec db/backup.sh ; empreintes des fichiers Storage via l'API
#  C) destruction de A, instance neuve B (autres secrets JWT), restauration avec db/restore.sh
#  D) comparaisons : comptages, séquences, objets (SHA-256), connexion par mot de passe, numérotation des factures
# Usage: restore-test.sh [<repo>]   — résultat dans logs/restore-test.log
set -euo pipefail
. /opt/carrosserie-cdv-app/db/lib-disposable.sh
REPO=${1:-$APP/work}; export PATH=$APP/tools/bun/bin:$PATH
WORK=$(mktemp -d $APP/.rt-XXXX); LOG=$APP/logs/restore-test.log
trap 'it_down; rm -rf "$WORK"' EXIT
say(){ echo "[$(date '+%F %T')] $*" | tee -a "$LOG"; }
PASS="Controle-Restauration-2026!"; EMAIL="controle-restauration@example.test"
api(){ curl -s -m 20 "$@"; }

say "A) instance source jetable"
it_up
DB_CONTAINER=cdvapp-it-db "$APP/db/migrate.sh" "$REPO" >/dev/null
docker exec -i cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q -v ON_ERROR_STOP=1 < "$APP/db/bootstrap.sql"
docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q -c "select setval('public.invoice_seq', 41)" >/dev/null
(cd "$REPO" && SUPABASE_IT_URL=http://127.0.0.1:3111 SUPABASE_IT_INVOICE_SEQ_START=41 SUPABASE_IT_ANON_KEY=$(it_env ANON_KEY) \
  SUPABASE_IT_SERVICE_KEY=$(it_env SERVICE_ROLE_KEY) bunx vitest run src/test/selfhosted.integration.test.ts >/dev/null 2>&1) \
  || { say "ECHEC : données fictives non créées"; exit 1; }
SRV=$(it_env SERVICE_ROLE_KEY)
uid=$(api -X POST -H "apikey: $SRV" -H "Authorization: Bearer $SRV" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"email_confirm\":true}" http://127.0.0.1:3111/auth/v1/admin/users | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["id"])')
docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -q -c "insert into public.user_roles(user_id,role) values('$uid','responsable')"
objects(){ docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -tA -c "select bucket_id||'/'||name from storage.objects order by 1" | while read -r o; do
  printf '%s %s\n' "$(api -H "apikey: $1" -H "Authorization: Bearer $1" "http://127.0.0.1:3111/storage/v1/object/$o" | sha256sum | cut -d' ' -f1)" "$o"; done; }
objects "$SRV" > "$WORK/objects-source.txt"

say "B) sauvegarde de la source"
mkdir -p "$WORK/backups"
BACKUP_ROOT=$WORK/backups DB_CONTAINER=cdvapp-it-db STORAGE_VOLUMES=$IT/volumes BACKUP_LOG=$WORK/backup.log OFFSITE_CMD= "$APP/db/backup.sh" >/dev/null
BK=$(ls -1d "$WORK"/backups/2* | tail -1)
grep -E '^(count|objects|seq)\|' "$BK/MANIFEST.txt" | sort > "$WORK/manifest-source.txt"

say "C) destruction de la source, nouvelle instance cible"
it_down; it_up
"$APP/db/restore.sh" "$BK" cdvapp-it-db "$IT/volumes" >/dev/null

say "D) vérifications"
mkdir -p "$WORK/check"
BACKUP_ROOT=$WORK/check DB_CONTAINER=cdvapp-it-db STORAGE_VOLUMES=$IT/volumes BACKUP_LOG=$WORK/backup.log OFFSITE_CMD= "$APP/db/backup.sh" >/dev/null
grep -E '^(count|objects|seq)\|' "$(ls -1d "$WORK"/check/2* | tail -1)/MANIFEST.txt" | sort > "$WORK/manifest-target.txt"
diff -u "$WORK/manifest-source.txt" "$WORK/manifest-target.txt" > "$WORK/diff.txt" && ok_counts=1 || ok_counts=0
SRV=$(it_env SERVICE_ROLE_KEY); ANON=$(it_env ANON_KEY)
objects "$SRV" > "$WORK/objects-target.txt"
diff -q "$WORK/objects-source.txt" "$WORK/objects-target.txt" >/dev/null && ok_files=1 || ok_files=0
TOKEN=$(api -X POST -H "apikey: $ANON" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" \
  "http://127.0.0.1:3111/auth/v1/token?grant_type=password" | python3 -I -c 'import json,sys;print(json.load(sys.stdin).get("access_token",""))')
[[ -n "$TOKEN" ]] && ok_login=1 || ok_login=0
last=$(docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -tA -c "select max(split_part(number,'-',3)::int) from public.invoices")
case_id=$(docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -tA -c "select id from public.cases limit 1")
H=(-H "apikey: $ANON" -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json')
q=$(api "${H[@]}" -d "{\"p_action\":\"save\",\"p_id\":null,\"p_data\":{\"case_id\":\"$case_id\",\"customer_name\":\"Contrôle\",\"lines\":[{\"kind\":\"Main-d’œuvre\",\"label\":\"x\",\"qty\":1,\"unit_price\":1}]}}" http://127.0.0.1:3111/rest/v1/rpc/quote_action | tr -d '"')
api "${H[@]}" -d "{\"p_action\":\"accept\",\"p_id\":\"$q\",\"p_data\":{\"method\":\"Signature\"}}" http://127.0.0.1:3111/rest/v1/rpc/quote_action >/dev/null
api "${H[@]}" -d "{\"p_action\":\"invoice\",\"p_id\":\"$q\",\"p_data\":{}}" http://127.0.0.1:3111/rest/v1/rpc/quote_action >/dev/null
next=$(docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -tA -c "select max(split_part(number,'-',3)::int) from public.invoices")
[[ "$next" == "$((last + 1))" ]] && ok_seq=1 || ok_seq=0
trig=$(docker exec cdvapp-it-db psql -U postgres -h localhost -d postgres -X -tA -c "select count(*) from pg_trigger where tgname='create_staff_profile'")

say "comptages identiques: $ok_counts ($(wc -l < "$WORK/manifest-source.txt") lignes) | fichiers identiques (SHA-256): $ok_files ($(wc -l < "$WORK/objects-source.txt") objets) | connexion mot de passe: $ok_login | facture suivante $last -> $next: $ok_seq | trigger profil: $trig"
[[ $ok_counts == 1 ]] || { say "Écarts :"; cat "$WORK/diff.txt" | tee -a "$LOG"; }
[[ $ok_counts$ok_files$ok_login$ok_seq$trig == 11111 ]] && { say "RESTAURATION VALIDÉE"; exit 0; } || { say "RESTAURATION EN ECHEC"; exit 1; }
