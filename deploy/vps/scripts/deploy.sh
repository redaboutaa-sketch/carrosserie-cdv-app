#!/usr/bin/env bash
# Deploy a Git ref (default: main) of carrosserie-cdv-app. Repeatable; never touches shared/ secrets.
# Steps: fetch -> install (frozen lockfile) -> tests + tsc -> build (Nitro node-server) -> new release dir
#        -> switch 'current' symlink -> restart service -> healthcheck -> auto-rollback on failure.
set -euo pipefail
APP=/opt/carrosserie-cdv-app; REF="${1:-main}"; KEEP=5
LOG=$APP/logs/deployments.log; export PATH=$APP/tools/bun/bin:$PATH
exec 9>$APP/.deploy.lock; flock -n 9 || { echo "Another deployment is running."; exit 1; }
log(){ echo "[$(date '+%F %T')] $*" | tee -a "$LOG"; }
# /connexion = 200 et / = redirection : une version qui ouvrirait le tableau de bord sans session est refusée.
# Pendant une maintenance (scripts/maintenance.sh on), le service répond volontairement 503.
code(){ curl -s -o /dev/null -w '%{http_code}' -m 5 "http://172.23.0.1:3101$1" || true; }
health(){ local want=200 root=307; [[ -f /etc/systemd/system/carrosserie-cdv-app.service.d/maintenance.conf ]] && want=503 root=503
  for i in $(seq 1 20); do [[ $(code /connexion) == "$want" && $(code /) == "$root" ]] && return 0; sleep 1; done; return 1; }
alive(){ for i in $(seq 1 20); do [[ $(code /) =~ ^(200|307|503)$ ]] && return 0; sleep 1; done; return 1; }

PREV=$(readlink "$APP/current" || true); PREV_SHA=$(cat "$APP/$PREV/COMMIT" 2>/dev/null || echo none)
log "Start deploy ref=$REF (current: $PREV_SHA)"
cd $APP/repo
[[ -z "$(git status --porcelain)" ]] || { log "FAILED: repo/ contains local changes (develop in /opt/carrosserie-cdv-app/work). Production unchanged."; exit 1; }
git fetch --quiet origin
git checkout --quiet --detach "origin/$REF" 2>/dev/null || git checkout --quiet --detach "$REF"
SHA=$(git rev-parse HEAD); S12=${SHA:0:12}; REL="$S12-$(date +%Y%m%d-%H%M%S)"
[[ "$SHA" == "$PREV_SHA" && "${FORCE:-0}" != 1 ]] && { log "Already at $SHA. Nothing to do (FORCE=1 to rebuild)."; exit 0; }
# Variables publiques VITE_* du bundle client : shared/build.env l'emporte sur le .env versionné (Vite charge
# .env.production.local en priorité ; *.local est ignoré par Git, le clone reste propre).
cp $APP/shared/build.env .env.production.local
BLOG=$APP/logs/build-$S12.log
# Images Lovable (/__l5e/...) copiées dans public/ AVANT le build (Nitro fige la liste des fichiers statiques)
$APP/scripts/fetch-assets.sh "$APP/repo" "$APP/repo" > "$BLOG" 2>&1 || { log "FAILED: assets Lovable non récupérés (voir $BLOG). Production unchanged."; exit 1; }
{ bun install --frozen-lockfile && bun run test && bunx tsc --noEmit -p . && NITRO_PRESET=node-server bun run build; } >> "$BLOG" 2>&1 \
  || { rm -rf public/__l5e .env.production.local; log "FAILED build/tests for $SHA (see $BLOG). Production unchanged."; exit 1; }
rm -rf public/__l5e .env.production.local   # garder le clone propre
grep -q '"preset": "node-server"' .output/nitro.json || { log "FAILED: build is not node-server. Production unchanged."; exit 1; }
"$APP/scripts/smoke-release.sh" "$APP/repo" "$APP/shared/app.env" >> "$BLOG" 2>&1 || { log "FAILED smoke test for $SHA: $(tail -1 "$BLOG"). Production unchanged."; exit 1; }
mkdir -p "$APP/releases/$REL"; cp -a .output "$APP/releases/$REL/"; echo "$SHA" > "$APP/releases/$REL/COMMIT"; chmod -R a+rX "$APP/releases/$REL"
basename "$PREV" > $APP/logs/previous.release
ln -sfn "releases/$REL" "$APP/current.new" && mv -Tf "$APP/current.new" "$APP/current"
systemctl restart carrosserie-cdv-app
if health; then
  log "OK deployed $SHA as releases/$REL (previous $PREV_SHA, rollback: scripts/rollback.sh previous)"
else
  log "FAILED healthcheck for $SHA -> rolling back to $PREV"
  [[ -n "$PREV" ]] && ln -sfn "$PREV" "$APP/current.new" && mv -Tf "$APP/current.new" "$APP/current" && systemctl restart carrosserie-cdv-app
  alive && log "Rollback OK ($PREV_SHA)" || log "Rollback healthcheck FAILED - check journalctl -u carrosserie-cdv-app"
  exit 1
fi
# keep the last $KEEP releases (never the current one)
cur=$(readlink $APP/current | xargs basename)
ls -1t $APP/releases | grep -v "^$cur$" | tail -n +$KEEP | while read -r d; do rm -rf "$APP/releases/$d"; done
