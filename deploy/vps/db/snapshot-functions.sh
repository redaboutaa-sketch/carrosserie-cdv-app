#!/usr/bin/env bash
# Avant une migration : enregistre les fonctions du schéma public et la règle des statuts de devis, pour pouvoir remettre
# l'ancienne version de l'application en service sans restaurer toute la base (aucune donnée n'est perdue).
#   snapshot-functions.sh <fichier.sql>
# Retour arrière : rejouer le fichier (psql -v ON_ERROR_STOP=1), puis scripts/rollback.sh previous. Les colonnes et tables
# ajoutées restent en place, sans effet ; un devis « Finalisé » redevient « Brouillon » (son PDF finalisé est conservé).
# Pour réappliquer ensuite la migration : l'inverse, avec un instantané pris juste avant le retour arrière.
set -euo pipefail
umask 077
OUT=${1:?fichier de sortie}; DB=${DB_CONTAINER:-cdvapp-sb-db}; [[ ! -e $OUT ]] || { echo "$OUT existe déjà"; exit 1; }
q(){ docker exec -i "$DB" psql -U postgres -h localhost -d postgres -XqtA -v ON_ERROR_STOP=1 -c "$1"; }
{
  echo "BEGIN;"; echo "SET LOCAL check_function_bodies = off;"
  q "select pg_get_functiondef(p.oid) || ';' from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' order by p.oid::regprocedure::text"
  echo "ALTER TABLE public.quotes DISABLE TRIGGER USER;"
  q "select case when pg_get_constraintdef(oid) like '%Finalisé%' then '' else 'UPDATE public.quotes SET status=''Brouillon'' WHERE status=''Finalisé'';' end from pg_constraint where conrelid='public.quotes'::regclass and conname='quotes_status_check'"
  echo "ALTER TABLE public.quotes DROP CONSTRAINT quotes_status_check;"
  q "select 'ALTER TABLE public.quotes ADD CONSTRAINT quotes_status_check ' || pg_get_constraintdef(oid) || ';' from pg_constraint where conrelid='public.quotes'::regclass and conname='quotes_status_check'"
  echo "ALTER TABLE public.quotes ENABLE TRIGGER USER;"; echo "COMMIT;"
} > "$OUT"
grep -q 'ADD CONSTRAINT quotes_status_check CHECK' "$OUT" || { rm -f "$OUT"; echo "Instantané incomplet"; exit 1; }
echo "Instantané enregistré : $OUT ($(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT") fonctions)"
