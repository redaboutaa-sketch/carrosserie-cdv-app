#!/usr/bin/env bash
# Crée (si besoin) un compte et lui attribue un rôle métier, directement sur le Supabase self-hosted.
# Sert surtout au PREMIER responsable (ensuite, le responsable attribue les rôles depuis l'application).
# Usage : grant-role.sh <email> <accueil|technicien|responsable>
#   - compte existant : seul le rôle est ajouté ;
#   - compte absent : le mot de passe est demandé au clavier (non affiché, jamais journalisé), e-mail confirmé d'office.
# Variables de test uniquement : TARGET_DB, TARGET_URL, TARGET_ENV, CDV_PASSWORD (non interactif).
set -euo pipefail
EMAIL=${1:?email}; ROLE=${2:?role}
[[ "$ROLE" =~ ^(accueil|technicien|responsable)$ ]] || { echo "Rôle invalide : $ROLE"; exit 2; }
[[ "$EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || { echo "E-mail invalide"; exit 2; }
DB=${TARGET_DB:-cdvapp-sb-db}; URL=${TARGET_URL:-http://127.0.0.1:3110}; ENVF=${TARGET_ENV:-/opt/carrosserie-cdv-app/supabase/.env}
SRV=$(grep -E '^SERVICE_ROLE_KEY=' "$ENVF" | cut -d= -f2-)
sql(){ docker exec -i "$DB" psql -U postgres -h localhost -d postgres -X -q -tA -v ON_ERROR_STOP=1 "$@"; }
uid=$(sql -v email="$EMAIL" <<'SQL'
select id from auth.users where lower(email)=lower(:'email');
SQL
)
if [[ -z "$uid" ]]; then
  PW=${CDV_PASSWORD:-}
  if [[ -z "$PW" ]]; then
    read -rsp "Mot de passe pour $EMAIL (8 caractères min.) : " PW; echo
    read -rsp "Confirmation : " PW2; echo; [[ "$PW" == "$PW2" ]] || { echo "Les mots de passe diffèrent"; exit 1; }
  fi
  (( ${#PW} >= 8 )) || { echo "Mot de passe trop court"; exit 1; }
  body=$(EMAIL="$EMAIL" PW="$PW" python3 -I -c 'import json,os;print(json.dumps({"email":os.environ["EMAIL"],"password":os.environ["PW"],"email_confirm":True,"user_metadata":{"display_name":os.environ["EMAIL"].split("@")[0]}}))')
  resp=$(printf '%s' "$body" | curl -s -m 20 -X POST -H "apikey: $SRV" -H "Authorization: Bearer $SRV" -H 'content-type: application/json' --data-binary @- "$URL/auth/v1/admin/users")
  uid=$(printf '%s' "$resp" | python3 -I -c 'import json,sys;print(json.load(sys.stdin).get("id",""))' 2>/dev/null || true)
  [[ -n "$uid" ]] || { echo "Création du compte refusée : $(printf '%s' "$resp" | head -c 300)"; exit 1; }
  echo "Compte créé : $EMAIL"
fi
sql -v uid="$uid" -v role="$ROLE" <<'SQL'
insert into public.user_roles(user_id, role) values (:'uid', :'role') on conflict (user_id, role) do nothing;
SQL
echo "Rôle « $ROLE » attribué à $EMAIL"
echo "[$(date '+%F %T')] Rôle $ROLE attribué à $EMAIL (grant-role.sh)" >> "${GRANT_LOG:-/opt/carrosserie-cdv-app/logs/deployments.log}"
