#!/usr/bin/env bash
# Sauvegarde Supabase self-hosted de Carrosserie CDV App -> /opt/carrosserie-cdv-app/backups/supabase/<horodatage>-<type>/
#   public+cdv_ops.dump   schéma + données + ACL (pg_dump -Fc)
#   auth-storage.dump     données seules des schémas auth et storage (utilisateurs, identités, hashs, buckets, métadonnées)
#   storage-files.tar.zst fichiers des buckets (volume storage)
#   config.tar.gz.gpg     configuration nécessaire à la restauration (secrets inclus) chiffrée (gpg AES256, passphrase locale)
#   app-ddl.sql           triggers/politiques de l'application posés sur auth.* et storage.* (rejoués après restauration)
#   MANIFEST.txt          nombre de lignes par table, nombre/taille des objets, SHA-256 des fichiers
# Rétention : 7 quotidiennes, 4 hebdomadaires (dimanche), 3 mensuelles (le 1er).
# Hors VPS : si OFFSITE_CMD est défini dans /opt/carrosserie-cdv-app/shared/backup.env, il reçoit le dossier chiffré.
set -euo pipefail
APP=/opt/carrosserie-cdv-app; ROOT=${BACKUP_ROOT:-$APP/backups/supabase}; DB=${DB_CONTAINER:-cdvapp-sb-db}
STORAGE_VOLUMES=${STORAGE_VOLUMES:-$APP/supabase/volumes}   # surchargés uniquement par restore-test.sh
PASSFILE=/root/.config/carrosserie-cdv-app/backup.passphrase
LOG=${BACKUP_LOG:-$APP/logs/backup.log}; STATUS=$ROOT/LAST_STATUS
[[ -f $APP/shared/backup.env ]] && . $APP/shared/backup.env
mkdir -p "$ROOT"; chmod 700 "$APP/backups" "$ROOT"
log(){ echo "[$(date '+%F %T')] $*" | tee -a "$LOG"; }
fail(){ [[ -n "${OUT:-}" && -d "$OUT" ]] && rm -rf -- "$OUT"; log "ECHEC sauvegarde : $*"; echo "FAIL $(date -Is) $*" > "$STATUS"; logger -p user.err -t carrosserie-cdv-app-backup "ECHEC sauvegarde : $*"; exit 1; }
trap 'fail "erreur ligne $LINENO"' ERR

dow=$(date +%u); dom=$(date +%d); kind=daily; [[ $dow == 7 ]] && kind=weekly; [[ $dom == 01 ]] && kind=monthly
OUT=$ROOT/$(date +%Y%m%d-%H%M%S)-$kind; mkdir -m 700 "$OUT"
docker inspect -f '{{.State.Health.Status}}' $DB | grep -q healthy || fail "base indisponible"
pgd(){ docker exec $DB pg_dump -U supabase_admin -h localhost -d postgres "$@"; }

pgd -Fc -n public -n cdv_ops > "$OUT/public+cdv_ops.dump"
pgd -Fc --data-only -n auth -n storage --exclude-table=auth.schema_migrations --exclude-table=storage.migrations > "$OUT/auth-storage.dump"
# Objets applicatifs posés sur les schémas auth/storage (absents des deux dumps ci-dessus) : triggers et politiques RLS
docker exec $DB psql -U supabase_admin -h localhost -d postgres -X -tA -q -c "set search_path='';" -c "
  select pg_get_triggerdef(t.oid)||';' from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
   join pg_proc f on f.oid=t.tgfoid join pg_namespace fn on fn.oid=f.pronamespace
   where not t.tgisinternal and n.nspname in ('auth','storage') and fn.nspname='public'
  union all
  select format('CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s;', policyname, schemaname, tablename, permissive, cmd,
         array_to_string(roles, ','), coalesce(' USING ('||qual||')',''), coalesce(' WITH CHECK ('||with_check||')',''))
    from pg_policies where schemaname='storage';" > "$OUT/app-ddl.sql"
grep -q 'create_staff_profile' "$OUT/app-ddl.sql" || fail "trigger create_staff_profile absent de app-ddl.sql"
tar -C "$STORAGE_VOLUMES" -cf - storage | zstd -q -T2 -o "$OUT/storage-files.tar.zst"

[[ -f $PASSFILE ]] || { install -d -m 700 "$(dirname $PASSFILE)"; openssl rand -base64 48 > $PASSFILE; chmod 600 $PASSFILE; log "Passphrase de chiffrement créée : $PASSFILE (à conserver HORS VPS)"; }
tar -C / -czf - opt/carrosserie-cdv-app/supabase/.env opt/carrosserie-cdv-app/supabase/docker-compose.cdv.yml opt/carrosserie-cdv-app/supabase/make-kong-cdv.sh opt/carrosserie-cdv-app/supabase/volumes/api/kong.cdv.yml opt/carrosserie-cdv-app/supabase/volumes/mail-templates \
  opt/carrosserie-cdv-app/supabase/UPSTREAM_COMMIT opt/carrosserie-cdv-app/shared opt/carrosserie-cdv-app/db \
  opt/carrosserie-cdv-app/proxy etc/systemd/system/carrosserie-cdv-app.service 2>/dev/null \
  | gpg --batch --yes --quiet --symmetric --cipher-algo AES256 --passphrase-file $PASSFILE -o "$OUT/config.tar.gz.gpg"

{
  echo "date=$(date -Is) kind=$kind app_commit=$(cat $APP/current/COMMIT 2>/dev/null)"
  docker exec $DB psql -U supabase_admin -h localhost -d postgres -X -tA -c "
    select format('count|%s|%s', t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', t), false, true, '')))[1]::text)
    from unnest(array(select quote_ident(table_schema)||'.'||quote_ident(table_name) from information_schema.tables
      where table_type='BASE TABLE' and (table_schema in ('public','cdv_ops') or (table_schema,table_name) in (('auth','users'),('auth','identities'),('storage','buckets'),('storage','objects'))) order by 1)) t;"
  docker exec $DB psql -U supabase_admin -h localhost -d postgres -X -tA -c "select 'objects|'||bucket_id||'|'||count(*)||'|'||coalesce(sum((metadata->>'size')::bigint),0) from storage.objects group by bucket_id order by 1;"
  docker exec $DB psql -U supabase_admin -h localhost -d postgres -X -tA -c "select 'seq|'||sequencename||'|'||coalesce(last_value::text,'(neuve)') from pg_sequences where schemaname='public' order by 1;"
  (cd "$OUT" && sha256sum public+cdv_ops.dump auth-storage.dump app-ddl.sql storage-files.tar.zst config.tar.gz.gpg | sed 's/^/sha256|/')
} > "$OUT/MANIFEST.txt"
chmod 600 "$OUT"/*

# Copie hors VPS (chiffrée) si configurée
if [[ -n "${OFFSITE_CMD:-}" ]]; then
  ENC="$OUT.offsite.tar.gpg"
  tar -C "$ROOT" -cf - "$(basename "$OUT")" | gpg --batch --yes --quiet --symmetric --cipher-algo AES256 --passphrase-file $PASSFILE -o "$ENC"
  OFFSITE_FILE="$ENC" bash -c "$OFFSITE_CMD" || fail "copie hors VPS"
  rm -f "$ENC"; log "Copie hors VPS OK"
fi

# Rétention
keep(){ ls -1d "$ROOT"/*-"$1" 2>/dev/null | sort -r | tail -n +$(( $2 + 1 )); }
for d in $(keep daily 7) $(keep weekly 4) $(keep monthly 3); do rm -rf -- "$d"; done

size=$(du -sh "$OUT" | cut -f1)
echo "OK $(date -Is) $OUT $size" > "$STATUS"; log "OK $OUT ($size)"
