#!/usr/bin/env bash
# Publie l'API Supabase sur https://supabase.carrosserie-cdv.fr via Traefik (labels), seulement si le DNS est prêt.
# Seuls /auth/v1, /rest/v1, /storage/v1 sont routés (Studio et /auth/v1/admin jamais publiés).
set -euo pipefail
D=supabase.carrosserie-cdv.fr; IP=76.13.44.177; S=/opt/carrosserie-cdv-app/supabase
for ns in 1.1.1.1 8.8.8.8; do got=$(nslookup $D $ns 2>/dev/null | awk '/^Address: /{print $2}' | grep -v : | head -1 || true)
  [[ "$got" == "$IP" ]] || { echo "DNS non prêt : $D via $ns -> '${got:-NXDOMAIN}' (attendu A $IP). Rien n'a été modifié."; exit 1; }; done
sed -i 's/^CDV_PUBLISH=.*/CDV_PUBLISH=true/' $S/.env
(cd $S && docker compose up -d api-gw >/dev/null 2>&1); sleep 25
R="--resolve $D:443:$IP"; A=$(grep -E '^ANON_KEY=' $S/.env | cut -d= -f2-)
for p in auth/v1/health storage/v1/status; do curl -s $R -m 10 -o /dev/null -w "$p %{http_code}\n" -H "apikey: $A" https://$D/$p; done
for p in "" project/default auth/v1/admin/users pg/tables; do curl -s $R -m 10 -o /dev/null -w "bloqué /$p -> %{http_code}\n" https://$D/$p; done
curl -s $R -m 10 -o /dev/null -D - -X OPTIONS -H 'Origin: https://app.carrosserie-cdv.fr' -H 'Access-Control-Request-Method: POST' https://$D/rest/v1/ | grep -i '^access-control-allow-origin'
echo | openssl s_client -connect $IP:443 -servername $D 2>/dev/null | openssl x509 -noout -subject -issuer -enddate
echo "[$(date '+%F %T')] Supabase API publiée sur https://$D" >> /opt/carrosserie-cdv-app/logs/deployments.log
