#!/usr/bin/env bash
# BASCULE Lovable Cloud -> Supabase self-hosted. À lancer UNIQUEMENT par un humain, après validation explicite :
#   scripts/cutover.sh <ref-git-validée> --confirm BASCULER [--source-vide]
# --source-vide : la base Lovable Cloud ne contient aucune donnée (confirmé par le propriétaire le 2026-12-20) :
#   pas d'accès source ni de migration de données ; démarrage sur la base self-hosted neuve
#   (premier responsable : db/grant-role.sh <email> responsable).
# Pré-requis vérifiés : API publiée (HTTPS), source.env présent, dernière répétition (dry-run) validée.
# Étapes : maintenance ON -> sauvegarde -> migration finale -> bascule des variables -> déploiement -> smoke test.
# La maintenance reste ACTIVE : l'humain vérifie (connexion, devis, documents) puis lance scripts/maintenance.sh off.
# En cas d'échec avant réouverture : retour automatique à Lovable Cloud (rollback-cutover.sh --before-reopen).
set -euo pipefail
APP=/opt/carrosserie-cdv-app; REF=${1:?ref}
[[ "${2:-} ${3:-}" == "--confirm BASCULER" ]] || { echo "Validation humaine requise : --confirm BASCULER"; exit 2; }
EMPTY=0; [[ "${4:-}" == "--source-vide" ]] && EMPTY=1
LOG=$APP/logs/deployments.log; say(){ echo "[$(date '+%F %T')] CUTOVER $*" | tee -a "$LOG"; }
ANON=$(grep -E '^ANON_KEY=' $APP/supabase/.env | cut -d= -f2-)
[[ $(curl -s --resolve supabase.carrosserie-cdv.fr:443:76.13.44.177 -m 10 -o /dev/null -w '%{http_code}' -H "apikey: $ANON" \
  https://supabase.carrosserie-cdv.fr/auth/v1/health) == 200 ]] || { echo "API Supabase non publiée (scripts/enable-supabase-proxy.sh)"; exit 1; }
if [[ $EMPTY == 0 ]]; then
  [[ -f $APP/shared/source.env ]] || { echo "shared/source.env absent (accès source) — ou --source-vide si Lovable Cloud est vide"; exit 1; }
  last=$(ls -1d $APP/logs/dry-run-* 2>/dev/null | tail -1)
  [[ -n "$last" ]] && grep -q "VALIDÉE" "$last/migration.log" || { echo "Aucune répétition validée (db/dry-run-real-source.sh)"; exit 1; }
fi
fail(){ say "ECHEC : $* -> retour Lovable Cloud"; $APP/scripts/rollback-cutover.sh --before-reopen || true; exit 1; }

say "début (ref $REF)"; $APP/scripts/maintenance.sh on
[[ $EMPTY == 1 ]] || say "RAPPEL : les écritures côté Lovable (carrosserie-parcours-client.lovable.app) doivent être suspendues"
$APP/db/backup.sh >/dev/null || fail "sauvegarde"
if [[ $EMPTY == 0 ]]; then $APP/db/migrate-from-source.sh $APP/shared/source.env || fail "migration finale"
else say "source vide : aucune donnée à migrer, démarrage sur la base self-hosted neuve"; fi
cp -a $APP/shared/cutover/build.env.selfhosted $APP/shared/build.env
cp -a $APP/shared/cutover/app.env.selfhosted $APP/shared/app.env; chgrp cdvapp $APP/shared/app.env
FORCE=1 $APP/scripts/deploy.sh "$REF" || fail "déploiement"
$APP/scripts/maintenance.sh on >/dev/null   # deploy.sh a redémarré le service : on garde la maintenance jusqu'à validation
say "migration et déploiement OK. Vérifier (connexion, devis, documents) puis : scripts/maintenance.sh off"
[[ $EMPTY == 1 ]] && [[ $(docker exec cdvapp-sb-db psql -U postgres -h localhost -d postgres -X -tA -c "select count(*) from public.user_roles where role='responsable'") == 0 ]] \
  && say "AUCUN responsable : créer le premier compte avec db/grant-role.sh <email> responsable"
say "Après réouverture, un retour à Lovable Cloud impose de réconcilier les données créées entre-temps."
