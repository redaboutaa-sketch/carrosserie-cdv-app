#!/usr/bin/env bash
# Restaure une sauvegarde (db/backup.sh) dans une instance Supabase VIDE (schéma public sans table).
# Usage: restore.sh <dossier-sauvegarde> <conteneur-db> <dossier-volumes-storage>
# Refuse toute cible non vide : ne remplace jamais des données existantes.
# Ordre : données auth+storage (sans trigger applicatif) -> schéma+données public/cdv_ops -> triggers/politiques auth/storage -> fichiers.
set -euo pipefail
B=${1:?dossier}; DB=${2:?conteneur db}; VOL=${3:?volumes storage}
psqla(){ docker exec -i "$DB" psql -U supabase_admin -h localhost -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
(cd "$B" && grep '^sha256|' MANIFEST.txt | cut -d'|' -f2 | sha256sum -c --quiet) || { echo "Empreintes SHA-256 incorrectes"; exit 1; }
n=$(psqla -tA -c "select count(*) from pg_tables where schemaname='public'"); [[ "$n" == 0 ]] || { echo "Cible non vide ($n tables publiques) : restauration refusée"; exit 1; }
u=$(psqla -tA -c "select count(*) from auth.users"); [[ "$u" == 0 ]] || { echo "Cible avec $u utilisateurs : restauration refusée"; exit 1; }
docker exec -i "$DB" pg_restore -U supabase_admin -h localhost -d postgres --data-only --disable-triggers --exit-on-error < "$B/auth-storage.dump"
# Le schéma public existe déjà dans toute instance Supabase : on retire sa seule entrée CREATE SCHEMA de la table des matières.
docker cp "$B/public+cdv_ops.dump" "$DB:/tmp/restore-public.dump"
docker exec "$DB" sh -c 'pg_restore -l /tmp/restore-public.dump | grep -vE "^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public " > /tmp/restore-public.list \
  && pg_restore -U supabase_admin -h localhost -d postgres --exit-on-error -L /tmp/restore-public.list /tmp/restore-public.dump; rc=$?; rm -f /tmp/restore-public.dump /tmp/restore-public.list; exit $rc'
psqla < "$B/app-ddl.sql"
zstd -q -d -c "$B/storage-files.tar.zst" | tar -C "$VOL" -xf -
echo "Restauration terminée depuis $B"
