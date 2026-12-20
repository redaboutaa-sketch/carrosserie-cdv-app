#!/usr/bin/env bash
# BASCULE Lovable Cloud -> Supabase self-hosted. À lancer UNIQUEMENT par un humain, après validation explicite :
#   scripts/cutover.sh <ref-git-validée> --confirm BASCULER
# Pré-requis vérifiés : API publiée (HTTPS), source.env présent, dernière répétition (dry-run) validée.
# Étapes : maintenance ON -> sauvegarde -> migration finale -> bascule des variables -> déploiement -> smoke test.
# La maintenance reste ACTIVE : l'humain vérifie (connexion, devis, documents) puis lance scripts/maintenance.sh off.
# En cas d'échec avant réouverture : retour automatique à Lovable Cloud (rollback-cutover.sh --before-reopen).
set -euo pipefail
APP=/opt/carrosserie-cdv-app; REF=${1:?ref}
[[ "${2:-} ${3:-}" == "--confirm BASCULER" ]] || { echo "Validation humaine requise : --confirm BASCULER"; exit 2; }
LOG=$APP/logs/deployments.log; say(){ echo "[$(date '+%F %T')] CUTOVER $*" | tee -a "$LOG"; }
ANON=$(grep -E '^ANON_KEY=' $APP/supabase/.env | cut -d= -f2-)
[[ $(curl -s --resolve supabase.carrosserie-cdv.fr:443:76.13.44.177 -m 10 -o /dev/null -w '%{http_code}' -H "apikey: $ANON" \
  https://supabase.carrosserie-cdv.fr/auth/v1/health) == 200 ]] || { echo "API Supabase non publiée (scripts/enable-supabase-proxy.sh)"; exit 1; }
[[ -f $APP/shared/source.env ]] || { echo "shared/source.env absent (accès source)"; exit 1; }
last=$(ls -1d $APP/logs/dry-run-* 2>/dev/null | tail -1)
[[ -n "$last" ]] && grep -q "VALIDÉE" "$last/migration.log" || { echo "Aucune répétition validée (db/dry-run-real-source.sh)"; exit 1; }
fail(){ say "ECHEC : $* -> retour Lovable Cloud"; $APP/scripts/rollback-cutover.sh --before-reopen || true; exit 1; }

say "début (ref $REF)"; $APP/scripts/maintenance.sh on
say "RAPPEL : les écritures côté Lovable (carrosserie-parcours-client.lovable.app) doivent être suspendues"
$APP/db/backup.sh >/dev/null || fail "sauvegarde"
$APP/db/migrate-from-source.sh $APP/shared/source.env || fail "migration finale"
cp -a $APP/shared/cutover/build.env.selfhosted $APP/shared/build.env
cp -a $APP/shared/cutover/app.env.selfhosted $APP/shared/app.env; chgrp cdvapp $APP/shared/app.env
FORCE=1 $APP/scripts/deploy.sh "$REF" || fail "déploiement"
$APP/scripts/maintenance.sh on >/dev/null   # deploy.sh a redémarré le service : on garde la maintenance jusqu'à validation
say "migration et déploiement OK. Vérifier (connexion, devis, documents) puis : scripts/maintenance.sh off"
say "Après réouverture, un retour à Lovable Cloud impose de réconcilier les données créées entre-temps."
