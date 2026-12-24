#!/usr/bin/env bash
# Génère volumes/api/kong.cdv.yml depuis le kong.yml OFFICIEL en limitant le plugin CORS à l'origine de l'application.
# À relancer après chaque mise à jour de la distribution Supabase, puis : docker compose up -d api-gw
set -euo pipefail
cd "$(dirname "$0")"; ORIGIN=${CORS_ORIGIN:-https://app.carrosserie-cdv.fr}
python3 -I - "$ORIGIN" <<'PY'
import re, sys
origin = sys.argv[1]
src = open("volumes/api/kong.yml").read()
def repl(m):
    ind = m.group(1)
    sub = ind + "  "
    return (f"{ind}- name: cors\n{sub}config:\n{sub}  origins: ['{origin}']\n{sub}  credentials: true\n{sub}  max_age: 3600\n"
            f"{sub}  methods: [GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS]\n")
out, n = re.subn(r"(?m)^(\s*)- name: cors[ \t]*$(?!\n\1  config:)", repl, src)
assert n > 0, "aucun plugin cors trouvé"
open("volumes/api/kong.cdv.yml", "w").write("# GÉNÉRÉ par make-kong-cdv.sh depuis kong.yml (officiel) — ne pas éditer\n" + out)
print(f"kong.cdv.yml : {n} plugins cors limités à {origin}")
PY
