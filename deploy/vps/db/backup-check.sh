#!/usr/bin/env bash
# Alerte si la dernière sauvegarde a échoué ou date de plus de 26 h (journal système, priorité err ;
# et e-mail via Brevo si ALERT_EMAIL + BREVO_API_KEY sont définis dans shared/backup.env).
set -uo pipefail
APP=/opt/carrosserie-cdv-app; S=$APP/backups/supabase/LAST_STATUS
[[ -f $APP/shared/backup.env ]] && . $APP/shared/backup.env
msg=""
if [[ ! -f $S ]]; then msg="aucune sauvegarde"; elif ! grep -q '^OK ' $S; then msg="dernière sauvegarde en échec : $(cat $S)";
elif (( $(date +%s) - $(stat -c %Y $S) > 26*3600 )); then msg="dernière sauvegarde trop ancienne : $(cat $S)"; fi
[[ -z "$msg" ]] && { echo "sauvegarde OK : $(cat $S)"; exit 0; }
logger -p user.err -t carrosserie-cdv-app-backup "ALERTE $msg"; echo "ALERTE $msg"
if [[ -n "${ALERT_EMAIL:-}" && -n "${BREVO_API_KEY:-}" ]]; then
  python3 -I -c 'import json,sys;print(json.dumps({"sender":{"email":sys.argv[1],"name":"Carrosserie CDV App"},"to":[{"email":sys.argv[2]}],"subject":"[ALERTE] Sauvegarde app.carrosserie-cdv.fr","textContent":sys.argv[3]}))' \
    "${BREVO_SENDER_EMAIL:-contact@carrosserie-cdv.fr}" "$ALERT_EMAIL" "$msg" \
  | curl -s -m 20 -o /dev/null -w '%{http_code}\n' -X POST -H "api-key: $BREVO_API_KEY" -H 'content-type: application/json' --data-binary @- https://api.brevo.com/v3/smtp/email
fi
exit 1
