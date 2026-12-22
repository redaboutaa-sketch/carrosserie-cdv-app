#!/usr/bin/env bash
# Invite un collaborateur sur le Supabase self-hosted et lui attribue son rôle. Aucun mot de passe n'est créé ici :
# la personne reçoit un e-mail et choisit le sien. Sert aussi au PREMIER responsable.
# Usage : invite-user.sh <email> <accueil|technicien|responsable> ["Nom affiché"]
# Un compte Google portant la même adresse vérifiée sera rattaché à ce compte ; toute autre adresse est refusée.
set -euo pipefail
EMAIL=${1:?email}; ROLE=${2:?role}; NAME=${3:-${EMAIL%%@*}}
[[ "$ROLE" =~ ^(accueil|technicien|responsable)$ ]] || { echo "Rôle invalide : $ROLE"; exit 2; }
[[ "$EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || { echo "E-mail invalide"; exit 2; }
DB=${TARGET_DB:-cdvapp-sb-db}; URL=${TARGET_URL:-http://127.0.0.1:3110}; ENVF=${TARGET_ENV:-/opt/carrosserie-cdv-app/supabase/.env}
SRV=$(grep -E '^SERVICE_ROLE_KEY=' "$ENVF" | cut -d= -f2-)
body=$(EMAIL="$EMAIL" NAME="$NAME" python3 -I -c 'import json,os;print(json.dumps({"email":os.environ["EMAIL"],"data":{"display_name":os.environ["NAME"]}}))')
# La clé passe par l'entrée standard de curl (-K -) : elle n'apparaît pas dans la liste des processus.
resp=$(printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SRV" "$SRV" | curl -s -m 30 -K - -X POST -H 'content-type: application/json' --data "$body" "$URL/auth/v1/invite")
uid=$(printf '%s' "$resp" | python3 -I -c 'import json,sys;print(json.load(sys.stdin).get("id",""))' 2>/dev/null || true)
[[ -n "$uid" ]] || { echo "Invitation refusée (compte déjà actif ? utiliser grant-role.sh) : $(printf '%s' "$resp" | head -c 300)"; exit 1; }
docker exec -i "$DB" psql -U postgres -h localhost -d postgres -X -q -tA -v ON_ERROR_STOP=1 -v uid="$uid" -v role="$ROLE" <<'SQL'
insert into public.user_roles(user_id, role) values (:'uid', :'role') on conflict (user_id, role) do nothing;
SQL
echo "Invitation envoyée à $EMAIL, rôle « $ROLE »"
echo "[$(date '+%F %T')] Invitation $EMAIL rôle $ROLE (invite-user.sh)" >> "${GRANT_LOG:-/opt/carrosserie-cdv-app/logs/deployments.log}"
