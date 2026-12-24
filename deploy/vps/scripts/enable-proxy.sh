#!/usr/bin/env bash
# Activates the Traefik route for app.carrosserie-cdv.fr once DNS points to this VPS.
set -euo pipefail
DOMAIN=app.carrosserie-cdv.fr; EXPECTED=76.13.44.177
SRC=/opt/carrosserie-cdv-app/proxy/carrosserie-cdv-app.yml; DST=/opt/traefik/dynamic/carrosserie-cdv-app.yml
LOG=/opt/carrosserie-cdv-app/logs/deployments.log
for ns in 1.1.1.1 8.8.8.8; do
  ip=$(nslookup "$DOMAIN" "$ns" 2>/dev/null | awk '/^Address: /{print $2}' | grep -v ':' | head -1 || true)
  [[ "$ip" == "$EXPECTED" ]] || { echo "DNS not ready: $DOMAIN via $ns -> '${ip:-NXDOMAIN}' (expected $EXPECTED). Nothing changed."; exit 1; }
done
python3 -I -c "import sys,yaml; yaml.safe_load(open(sys.argv[1]))" "$SRC"
[[ -f "$DST" ]] && cp -a "$DST" "/opt/carrosserie-cdv-app/backups/traefik-$(date +%Y%m%d-%H%M%S).yml"
install -m 644 -o root -g root "$SRC" "$DST"
echo "[$(date '+%F %T')] Traefik route installed: $DST" | tee -a "$LOG"
echo "Certificate is requested by Traefik (TLS-ALPN). Check: docker logs traefik --since 5m 2>&1 | grep -i carrosserie-cdv-app"
