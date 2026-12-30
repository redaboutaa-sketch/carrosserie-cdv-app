#!/usr/bin/env bash
# Contrôle de sécurité d'un build AVANT mise en service : démarre .output sur un port local isolé et vérifie que
# l'accès anonyme est fermé. Usage : smoke-release.sh <dossier contenant .output> [fichier env]
set -euo pipefail
DIR=${1:?dossier}; ENVF=${2:-/opt/carrosserie-cdv-app/shared/app.env}; SPORT=${SMOKE_PORT:-3199}; B=http://127.0.0.1:$SPORT
fail(){ echo "SMOKE KO : $*"; exit 1; }
# 1. Aucune donnée fictive ni courtier OAuth Lovable dans le build
for m in "Camille Durand" "Vue de démonstration" "/~oauth"; do
  grep -rqsF -- "$m" "$DIR/.output/public" "$DIR/.output/server" && fail "marqueur interdit dans le build : $m"
done
grep -rqsE 'SUPABASE_SERVICE_ROLE_KEY|DEEPSEEK_API_KEY|BREVO_API_KEY|SMTP_PASSWORD|DOCUMENSO_API_KEY|DOCUMENSO_WEBHOOK_SECRET' "$DIR/.output/public" && fail "nom de secret serveur dans le bundle public"
# 2. Serveur temporaire
# --env-file et non « . fichier » : comme systemd, accepte les valeurs avec espaces non protégés (BREVO_SENDER_NAME) ;
# les variables déjà présentes dans l'environnement (hôte, port) l'emportent sur le fichier.
ERR=$(mktemp)
HOST=127.0.0.1 NITRO_HOST=127.0.0.1 PORT=$SPORT NITRO_PORT=$SPORT node --env-file="$ENVF" "$DIR/.output/server/index.mjs" >/dev/null 2>"$ERR" & pid=$!
trap 'kill $pid 2>/dev/null || true; rm -f "$ERR"' EXIT
for _ in $(seq 1 40); do curl -s -o /dev/null -m 2 $B/connexion && break; sleep .25; done
kill -0 $pid 2>/dev/null || fail "le serveur ne démarre pas : $(head -c 300 "$ERR" | tr '\n' ' ')"
# 3. Page de connexion rendue, routes métier redirigées, HTML sans contenu métier
[[ $(curl -s -m 15 -o /dev/null -w '%{http_code}' $B/connexion) == 200 ]] || fail "/connexion ne répond pas 200"
for p in / /planning /clients /vehicules /qualite /etats-des-lieux /devis /interventions /pieces /rentabilite /objectifs /notifications /equipe /utilisateurs /parametres "/?demo=1"; do
  r=$(curl -s -m 15 -D - -w '\n%{http_code}' "$B$p"); code=${r##*$'\n'}
  [[ $code == 307 || $code == 302 || $code == 303 ]] || fail "$p répond $code sans session (redirection attendue)"
  grep -qiE '^location: [^ ]*/connexion' <<<"$r" || fail "$p ne redirige pas vers /connexion"
  grep -qE 'vehicle-table|class="sidebar|nav-item' <<<"$r" && fail "$p contient du contenu applicatif"
done
# 4. Signature en ligne : sans secret, ni webhook ni contrôle périodique (404 quand l'option est désactivée)
for p in /api/webhooks/documenso /api/signatures/sync; do
  code=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "$B$p")
  [[ $code == 401 || $code == 404 ]] || fail "$p répond $code sans secret"
done
echo "SMOKE OK : accès anonyme fermé, aucun mode démonstration"
