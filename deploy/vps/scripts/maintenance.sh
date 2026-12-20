#!/usr/bin/env bash
# maintenance.sh on|off|status — remplace temporairement l'application par une page 503 (même port, même service).
set -euo pipefail
DROP=/etc/systemd/system/carrosserie-cdv-app.service.d/maintenance.conf
case "${1:-status}" in
  on)  install -d /etc/systemd/system/carrosserie-cdv-app.service.d
       printf '[Service]\nExecStart=\nExecStart=/usr/bin/node /opt/carrosserie-cdv-app/scripts/maintenance.mjs\n' > $DROP
       systemctl daemon-reload; systemctl restart carrosserie-cdv-app; echo "[$(date '+%F %T')] Maintenance ON" >> /opt/carrosserie-cdv-app/logs/deployments.log ;;
  off) rm -f $DROP; systemctl daemon-reload; systemctl restart carrosserie-cdv-app; echo "[$(date '+%F %T')] Maintenance OFF" >> /opt/carrosserie-cdv-app/logs/deployments.log ;;
  status) [[ -f $DROP ]] && echo "maintenance: ON" || echo "maintenance: OFF" ;;
  *) echo "usage: $0 on|off|status"; exit 2 ;;
esac
