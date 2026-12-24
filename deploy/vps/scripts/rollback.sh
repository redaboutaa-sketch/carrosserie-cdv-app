#!/usr/bin/env bash
# Usage: rollback.sh            -> list releases
#        rollback.sh <release-dir>    -> switch to that release ; rollback.sh previous -> previous release
set -euo pipefail
APP=/opt/carrosserie-cdv-app; LOG=$APP/logs/deployments.log
cur=$(basename "$(readlink $APP/current)")
if [[ $# -eq 0 ]]; then ls -1t $APP/releases | while read -r d; do echo "$d $( [[ $d == $cur ]] && echo '<- current')"; done; exit 0; fi
T="$1"; [[ "$T" == previous ]] && T=$(cat $APP/logs/previous.release)
[[ -f "$APP/releases/$T/.output/server/index.mjs" ]] || { echo "Release $T not found"; exit 1; }
ln -sfn "releases/$T" "$APP/current.new" && mv -Tf "$APP/current.new" "$APP/current"
echo "$cur" > $APP/logs/previous.release
systemctl restart carrosserie-cdv-app; sleep 3
c=$(curl -s -o /dev/null -w '%{http_code}' -m 5 http://172.23.0.1:3101/ || true)
echo "[$(date '+%F %T')] Rollback $cur -> $T (health $c)" | tee -a "$LOG"
