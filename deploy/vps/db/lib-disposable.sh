# Bibliothèque : instance Supabase JETABLE isolée, sans Traefik ni Studio. À sourcer ; appeler it_up puis it_down (trap).
# Par défaut : projet cdv-app-sb-it, conteneurs cdvapp-it-*, 127.0.0.1:3111, sous-réseau 10.248.142.0/27.
# Seconde instance simultanée : IT_NAME=it2 IT_PORT=3112 IT_SUBNET=10.248.143.0/27.
APP=/opt/carrosserie-cdv-app
: "${IT_NAME:=it}" "${IT_PORT:=3111}" "${IT_SUBNET:=10.248.142.0/27}"
it_up() {
  IT=$(mktemp -d $APP/.it-XXXX)
  tar -C "$APP/supabase" --exclude=./volumes/db/data --exclude=./volumes/storage --exclude=./.env -cf - . | tar -C "$IT" -xf -
  mkdir -p "$IT/volumes/storage"
  # Teste la configuration du dépôt (et non celle installée) : IT_OVERLAY=<repo>/deploy/vps/supabase
  if [[ -n "${IT_OVERLAY:-}" ]]; then
    cp "$IT_OVERLAY/docker-compose.cdv.yml" "$IT/"; mkdir -p "$IT/volumes/mail-templates"; cp "$IT_OVERLAY"/mail-templates/*.html "$IT/volumes/mail-templates/"
  fi
  (cd "$IT" && cp .env.example .env && sh utils/generate-keys.sh --update-env >/dev/null 2>&1)
  cat >> "$IT/.env" <<ENV
COMPOSE_FILE=docker-compose.yml:docker-compose.kong.yml:docker-compose.cdv.yml:docker-compose.it.yml
COMPOSE_PROJECT_NAME=cdv-app-sb-${IT_NAME}
SUPABASE_PUBLIC_URL=http://127.0.0.1:${IT_PORT}
API_EXTERNAL_URL=http://127.0.0.1:${IT_PORT}/auth/v1
SITE_URL=http://127.0.0.1:3000
CDV_PUBLISH=false
DASHBOARD_USERNAME=it
STUDIO_DEFAULT_ORGANIZATION=it
DASHBOARD_PASSWORD=$(openssl rand -hex 16)
ENV
  # Réglages propres à un test (SMTP factice, origine autorisée…)
  [[ -n "${IT_EXTRA_ENV:-}" ]] && printf '%s\n' "$IT_EXTRA_ENV" >> "$IT/.env"
  [[ -n "${IT_APP_ORIGIN:-}" ]] && sed -i "s#https://app.carrosserie-cdv.fr#$IT_APP_ORIGIN#g" "$IT/volumes/api/kong.cdv.yml"
  cat > "$IT/docker-compose.it.yml" <<YML
name: cdv-app-sb-${IT_NAME}
services:
  db: { container_name: cdvapp-${IT_NAME}-db }
  auth: { container_name: cdvapp-${IT_NAME}-auth }
  rest: { container_name: cdvapp-${IT_NAME}-rest }
  storage: { container_name: cdvapp-${IT_NAME}-storage }
  meta: { container_name: cdvapp-${IT_NAME}-meta }
  mail-templates: { container_name: cdvapp-${IT_NAME}-mail-templates }
  studio: { container_name: cdvapp-${IT_NAME}-studio, profiles: [disabled] }
  api-gw:
    container_name: cdvapp-${IT_NAME}-gateway
    ports: !override ["127.0.0.1:${IT_PORT}:8000/tcp"]
    networks: !override
      default: { aliases: [envoy, kong] }
    labels: !override { traefik.enable: "false" }
networks:
  default:
    ipam: { config: [ { subnet: ${IT_SUBNET} } ] }
YML
  (cd "$IT" && docker compose up -d --wait --wait-timeout 240 >/dev/null 2>&1) || { (cd "$IT" && docker compose ps); echo "Instance jetable KO"; return 1; }
}
it_down() { [[ -n "${IT:-}" && -d "$IT" ]] || return 0; (cd "$IT" && docker compose -p cdv-app-sb-${IT_NAME} down -v --remove-orphans >/dev/null 2>&1) || true; rm -rf "$IT"; }
it_env() { grep -E "^$1=" "$IT/.env" | cut -d= -f2-; }
