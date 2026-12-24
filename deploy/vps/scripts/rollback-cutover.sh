#!/usr/bin/env bash
# Retour à Lovable Cloud : variables d'origine + dernière release construite avec les variables Lovable.
# Les données Lovable Cloud ne sont jamais modifiées par la migration. ATTENTION : si les écritures ont été
# rouvertes sur le self-hosted, exporter d'abord les données créées depuis la bascule pour les reporter dans Lovable.
set -euo pipefail
APP=/opt/carrosserie-cdv-app
[[ "${1:-}" == --before-reopen || "${1:-}" == --confirm ]] || { echo "Usage: $0 --before-reopen | --confirm (après réouverture : réconciliation préalable requise)"; exit 2; }
cp -a $APP/shared/cutover/build.env.lovable $APP/shared/build.env
cp -a $APP/shared/cutover/app.env.lovable $APP/shared/app.env; chgrp cdvapp $APP/shared/app.env
rel=""
for d in $(ls -1t $APP/releases); do grep -rqs 'lovable.cloud' $APP/releases/$d/.output/public/assets && { rel=$d; break; }; done
[[ -n "$rel" ]] || { echo "Aucune release Lovable Cloud disponible : lancer scripts/deploy.sh main"; exit 1; }
rm -f /etc/systemd/system/carrosserie-cdv-app.service.d/maintenance.conf; systemctl daemon-reload
$APP/scripts/rollback.sh "$rel"
echo "[$(date '+%F %T')] ROLLBACK CUTOVER -> Lovable Cloud ($rel)" | tee -a $APP/logs/deployments.log
