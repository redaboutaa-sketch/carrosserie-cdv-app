#!/usr/bin/env bash
# Migration des DONNÉES Lovable Cloud (Supabase hébergé) -> Supabase self-hosted (schéma déjà créé par db/migrate.sh).
#
# Configuration : fichier (chmod 600) passé en 1er argument, par défaut /opt/carrosserie-cdv-app/shared/source.env :
#   SOURCE_DB_URL=postgresql://...      connexion PostgreSQL source autorisée à lire public, auth, storage (pg_dump)
#   SOURCE_URL=https://....             URL API Supabase source (téléchargement des fichiers Storage)
#   SOURCE_SERVICE_KEY=...              clé service_role (ou sb_secret_) source, pour lire les fichiers privés
#   SOURCE_DOCKER_NETWORK=              (tests uniquement) réseau Docker pour joindre une source locale
# Cible : TARGET_DB (défaut cdvapp-sb-db), TARGET_URL (défaut http://127.0.0.1:3110), clé service lue dans TARGET_ENV.
#
# Garanties : refuse une cible contenant déjà des données ; conserve UUID, numéros, séquences, hashs de mots de passe,
# identités, chemins et métadonnées Storage ; triggers désactivés pendant le chargement (valeurs source inchangées,
# factures non réémises) ; une seule transaction pour la base ; comparaison des comptages et des SHA-256 à la fin.
# Ne modifie JAMAIS la source (lecture seule). Rapport : logs/migration-<date>/.
set -euo pipefail
APP=/opt/carrosserie-cdv-app
CONF=${1:-$APP/shared/source.env}; [[ -f "$CONF" ]] || { echo "Configuration source absente : $CONF"; exit 1; }
set -a; . "$CONF"; set +a
: "${SOURCE_DB_URL:?SOURCE_DB_URL manquant}" "${SOURCE_URL:?SOURCE_URL manquant}" "${SOURCE_SERVICE_KEY:?SOURCE_SERVICE_KEY manquant}"
TARGET_DB=${TARGET_DB:-cdvapp-sb-db}; TARGET_URL=${TARGET_URL:-http://127.0.0.1:3110}
TARGET_ENV=${TARGET_ENV:-$APP/supabase/.env}; TARGET_SERVICE_KEY=$(grep -E '^SERVICE_ROLE_KEY=' "$TARGET_ENV" | cut -d= -f2-)
PGIMAGE=$(docker inspect -f '{{.Config.Image}}' "$TARGET_DB")
OUT=${MIGRATION_OUT:-$APP/logs/migration-$(date +%Y%m%d-%H%M%S)}; mkdir -p -m 700 "$OUT"
say(){ echo "[$(date '+%F %T')] $*" | tee -a "$OUT/migration.log"; }
NET=(); [[ -n "${SOURCE_DOCKER_NETWORK:-}" ]] && NET=(--network "$SOURCE_DOCKER_NETWORK")
ENVF=$(mktemp "$OUT/.env-XXXX"); chmod 600 "$ENVF"; printf 'SOURCE_DB_URL=%s\n' "$SOURCE_DB_URL" > "$ENVF"; trap 'rm -f "$ENVF"' EXIT
src_sql(){ docker run --rm -i "${NET[@]}" --env-file "$ENVF" "$PGIMAGE" sh -c 'psql "$SOURCE_DB_URL" -X -q -tA -v ON_ERROR_STOP=1' ; }
src_dump(){ docker run --rm "${NET[@]}" --env-file "$ENVF" "$PGIMAGE" sh -c "pg_dump \"\$SOURCE_DB_URL\" $*"; }
tgt_sql(){ docker exec -i "$TARGET_DB" psql -U supabase_admin -h localhost -d postgres -X -q -tA -v ON_ERROR_STOP=1; }

INVENTORY="
select format('count|%s|%s', t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', t), false, true, '')))[1]::text)
  from unnest(array(select quote_ident(table_schema)||'.'||quote_ident(table_name) from information_schema.tables
   where table_type='BASE TABLE' and (table_schema='public' or (table_schema,table_name) in
    (('auth','users'),('auth','identities'),('storage','buckets'),('storage','objects'))) order by 1)) t;
select 'seq|'||sequencename||'|'||coalesce(last_value::text,'(neuve)') from pg_sequences where schemaname='public' order by 1;
select 'objects|'||bucket_id||'|'||count(*)||'|'||coalesce(sum((metadata->>'size')::bigint),0) from storage.objects group by bucket_id order by 1;
select 'invoices|'||coalesce(min(number),'-')||'|'||coalesce(max(number),'-')||'|'||count(*) from public.invoices;"

say "0) cible vide ?"
busy=$(echo "select (select count(*) from auth.users) + (select count(*) from storage.objects) + coalesce((select sum(n_live_tup) from pg_stat_user_tables where schemaname='public'),0);" | tgt_sql)
# Seules exceptions tolérées : valeurs par défaut insérées par les migrations elles-mêmes (remplacées par celles de la source).
SEEDED="public.service_rates public.company_settings"
rows=$(echo "$INVENTORY" | tgt_sql | awk -F'|' -v seeded=" $SEEDED " '$1=="count" && $2 ~ /^(public\.|auth\.users|storage\.objects)/ && index(seeded, " "$2" ")==0 {s+=$3} END{print s+0}')
[[ "$rows" == 0 ]] || { say "REFUS : la cible contient déjà $rows lignes (public/auth.users/storage.objects). Aucune modification."; exit 1; }

say "1) inventaire source (lecture seule)"
echo "$INVENTORY" | src_sql | sort > "$OUT/inventory-source.txt"
echo "select 'pg|'||current_setting('server_version'); select 'drizzle|'||coalesce((select string_agg(hash,',' order by created_at) from drizzle.__drizzle_migrations),'(table absente)');" \
  | src_sql > "$OUT/source-info.txt" 2>/dev/null || echo "drizzle|(table absente)" >> "$OUT/source-info.txt"
say "   $(grep -c '^count|' "$OUT/inventory-source.txt") tables, $(awk -F'|' '$1=="count"&&$2=="auth.users"{print $3}' "$OUT/inventory-source.txt") utilisateurs, factures $(grep '^invoices|' "$OUT/inventory-source.txt" | cut -d'|' -f2-)"

say "2) comparaison des schémas public (source vs cible créée par les migrations du dépôt)"
norm(){ grep -vE '^(--|SET |SELECT pg_catalog\.set_config|\\(un)?restrict )' | sed -E 's/[[:space:]]+$//' | grep -v '^$'; }
src_dump --schema-only -n public --no-owner --no-privileges | norm > "$OUT/schema-source.sql"
docker exec "$TARGET_DB" pg_dump -U supabase_admin -h localhost -d postgres --schema-only -n public --no-owner --no-privileges | norm > "$OUT/schema-target.sql"
if ! diff -u "$OUT/schema-source.sql" "$OUT/schema-target.sql" > "$OUT/schema.diff"; then
  say "   ÉCART DE SCHÉMA : voir $OUT/schema.diff ($(grep -c '^[-+][^-+]' "$OUT/schema.diff") lignes)"
  [[ "${ACCEPT_SCHEMA_DIFF:-0}" == 1 ]] || { say "ARRÊT : analyser l'écart (migration non jouée en production ?) puis relancer avec ACCEPT_SCHEMA_DIFF=1 si sans risque."; exit 2; }
else say "   schémas identiques"; fi

say "3) export des données source"
src_dump --data-only -n public -Fc > "$OUT/data-public.dump"
src_dump --data-only -t auth.users -t auth.identities -Fc > "$OUT/data-auth-storage.dump"
# Buckets : paramètres de la source appliqués par upsert (la suppression directe dans storage.* est interdite)
echo "select format('insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types,created_at) values(%L,%L,%L,%s,%L,%L) on conflict (id) do update set public=excluded.public, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types, created_at=excluded.created_at;', id, name, public, coalesce(file_size_limit::text,'null'), allowed_mime_types, created_at) from storage.buckets order by id;" | src_sql > "$OUT/buckets.sql"
sha256sum "$OUT"/data-*.dump "$OUT/buckets.sql" > "$OUT/SHA256SUMS"

say "4) chargement cible (une transaction, triggers désactivés)"
echo "truncate ${SEEDED// /, };" | tgt_sql   # valeurs par défaut des migrations, remplacées par celles de la source
tgt_sql < "$OUT/buckets.sql"
for d in data-auth-storage data-public; do
  docker cp "$OUT/$d.dump" "$TARGET_DB:/tmp/$d.dump"
  docker exec "$TARGET_DB" sh -c "pg_restore -U supabase_admin -h localhost -d postgres --data-only --disable-triggers --single-transaction --exit-on-error /tmp/$d.dump; rc=\$?; rm -f /tmp/$d.dump; exit \$rc" 2>&1 | tee -a "$OUT/migration.log"
done
tgt_sql < "$APP/db/bootstrap.sql" >/dev/null   # buckets attendus présents et privés, privilèges de compatibilité
echo "select 'buckets publics: '||count(*) from storage.buckets where public;" | tgt_sql | tee -a "$OUT/migration.log"

say "5) fichiers Storage (API source -> API cible, chemins et métadonnées conservés, SHA-256)"
echo "select id||'|'||bucket_id||'|'||name||'|'||coalesce(metadata->>'mimetype','application/octet-stream')||'|'||coalesce(owner_id::text, owner::text,'')||'|'||created_at||'|'||coalesce(updated_at::text,'')||'|'||coalesce(user_metadata::text,'')
  from storage.objects order by bucket_id, name;" | src_sql > "$OUT/objects-source.txt"
: > "$OUT/objects-sha.txt"; TMPF=$(mktemp "$OUT/.obj-XXXX")
while IFS='|' read -r id bucket name mime owner created updated umeta; do
  [[ -z "$id" ]] && continue
  enc=$(python3 -I -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$name")
  curl -fsS -m 300 -H "apikey: $SOURCE_SERVICE_KEY" -H "Authorization: Bearer $SOURCE_SERVICE_KEY" -o "$TMPF" "$SOURCE_URL/storage/v1/object/$bucket/$enc"
  s1=$(sha256sum "$TMPF" | cut -d' ' -f1)
  curl -fsS -m 300 -X POST -H "apikey: $TARGET_SERVICE_KEY" -H "Authorization: Bearer $TARGET_SERVICE_KEY" -H "content-type: $mime" -H "x-upsert: false" \
    --data-binary @"$TMPF" "$TARGET_URL/storage/v1/object/$bucket/$enc" >/dev/null
  printf "update storage.objects set id='%s', owner=nullif('%s','')::uuid, owner_id=nullif('%s',''), created_at='%s', updated_at=coalesce(nullif('%s','')::timestamptz, updated_at), user_metadata=nullif(\$m\$%s\$m\$,'')::jsonb where bucket_id='%s' and name=\$n\$%s\$n\$;\n" \
    "$id" "$owner" "$owner" "$created" "$updated" "$umeta" "$bucket" "$name" | tgt_sql
  curl -fsS -m 300 -H "apikey: $TARGET_SERVICE_KEY" -H "Authorization: Bearer $TARGET_SERVICE_KEY" -o "$TMPF" "$TARGET_URL/storage/v1/object/$bucket/$enc"
  s2=$(sha256sum "$TMPF" | cut -d' ' -f1)
  echo "$([[ $s1 == "$s2" ]] && echo OK || echo DIFF) $s1 $bucket/$name" >> "$OUT/objects-sha.txt"
done < "$OUT/objects-source.txt"
rm -f "$TMPF"

say "6) vérifications"
echo "$INVENTORY" | tgt_sql | sort > "$OUT/inventory-target.txt"
grep -vE '^objects\|' "$OUT/inventory-source.txt" > "$OUT/a"; grep -vE '^objects\|' "$OUT/inventory-target.txt" > "$OUT/b"
diff -u "$OUT/a" "$OUT/b" > "$OUT/inventory.diff" && ok_rows=1 || ok_rows=0; rm -f "$OUT/a" "$OUT/b"
n_obj=$(wc -l < "$OUT/objects-source.txt"); n_ok=$(grep -c '^OK ' "$OUT/objects-sha.txt" || true)
[[ "$n_obj" == "$n_ok" ]] && ok_files=1 || ok_files=0
rls=$(echo "select count(*) from pg_tables where schemaname='public' and not rowsecurity;" | tgt_sql)
say "lignes/séquences/numéros identiques: $ok_rows | fichiers identiques: $ok_files ($n_ok/$n_obj) | tables sans RLS: $rls"
[[ $ok_rows == 1 ]] || cat "$OUT/inventory.diff" | tee -a "$OUT/migration.log"
[[ $ok_rows$ok_files == 11 && $rls == 0 ]] && { say "MIGRATION DES DONNÉES VALIDÉE ($OUT)"; exit 0; } || { say "MIGRATION À ANALYSER ($OUT)"; exit 1; }
