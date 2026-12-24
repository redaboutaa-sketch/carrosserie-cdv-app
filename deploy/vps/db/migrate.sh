#!/usr/bin/env bash
# Applique les migrations Drizzle (dépôt, lecture seule) sur le Supabase self-hosted, dans l'ordre du journal,
# chacune dans une transaction, une seule fois (suivi : cdv_ops.applied_migrations avec SHA-256).
# Usage: migrate.sh [--dry-run] [<repo-dir>]   (défaut: /opt/carrosserie-cdv-app/work)
set -euo pipefail
DRY=0; [[ "${1:-}" == --dry-run ]] && { DRY=1; shift; }
REPO=${1:-/opt/carrosserie-cdv-app/work}; DB=${DB_CONTAINER:-cdvapp-sb-db}
psqlc(){ docker exec -i "$DB" psql -U postgres -h localhost -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
psqlc <<'SQL'
CREATE SCHEMA IF NOT EXISTS cdv_ops;
REVOKE ALL ON SCHEMA cdv_ops FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS cdv_ops.applied_migrations(name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(), note text);
SQL
for tag in $(python3 -I -c 'import json,sys;print("\n".join(e["tag"] for e in json.load(open(sys.argv[1]))["entries"]))' "$REPO/drizzle/migrations/meta/_journal.json"); do
  f="$REPO/drizzle/migrations/$tag.sql"; sum=$(sha256sum "$f" | cut -d' ' -f1)
  prev=$(psqlc -tA -c "select sha256 from cdv_ops.applied_migrations where name='$tag'")
  if [[ -n "$prev" ]]; then [[ "$prev" == "$sum" ]] || { echo "ERREUR: $tag déjà appliquée mais modifiée depuis (sha différent)"; exit 1; }; continue; fi
  if [[ $DRY == 1 ]]; then echo "à appliquer: $tag"; continue; fi
  { echo "BEGIN;"; sed 's/--> statement-breakpoint//' "$f"; echo ";"; echo "INSERT INTO cdv_ops.applied_migrations(name,sha256) VALUES('$tag','$sum');"; echo "COMMIT;"; } | psqlc >/dev/null
  echo "appliquée: $tag"
done
# Les tables créées par une migration héritent de TRUNCATE pour anon/authenticated (privilèges par défaut) : on le retire.
[[ $DRY == 1 ]] || echo "revoke truncate, trigger, references on all tables in schema public from anon, authenticated;" | psqlc
