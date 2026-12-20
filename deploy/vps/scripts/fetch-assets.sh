#!/usr/bin/env bash
# Copie les images Lovable (src/assets/*.asset.json -> /__l5e/assets-v1/...) dans <output>/public,
# via un cache local (shared/assets). Le CDN Lovable n'est contacté qu'au build, si le cache est vide.
# Usage: fetch-assets.sh <repo-dir> <output-dir>
set -euo pipefail
REPO=${1:?repo}; OUT=${2:?output}; CACHE=/opt/carrosserie-cdv-app/shared/assets
shopt -s nullglob; files=("$REPO"/src/assets/*.asset.json)
for f in "${files[@]}"; do
  read -r url project size < <(python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d["url"],d["project_id"],d["size"])' "$f")
  [[ "$url" =~ ^/__l5e/assets-v1/[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || { echo "URL refusée: $url" >&2; exit 1; }
  c="$CACHE$url"
  if [[ ! -f "$c" || "$(stat -c %s "$c")" != "$size" ]]; then
    mkdir -p "$(dirname "$c")"; tmp=$(mktemp "$c.XXXX")
    curl -fsS --max-time 60 -o "$tmp" "https://${project}.lovableproject.com${url}" || curl -fsS --max-time 60 -o "$tmp" "https://carrosserie-parcours-client.lovable.app${url}"
    [[ "$(stat -c %s "$tmp")" == "$size" ]] || { rm -f "$tmp"; echo "Taille incorrecte: $url" >&2; exit 1; }
    chmod 644 "$tmp"; mv "$tmp" "$c"; echo "téléchargé $url"
  fi
  install -D -m 644 "$c" "$OUT/public$url"
done
echo "assets: ${#files[@]} fichier(s)"
