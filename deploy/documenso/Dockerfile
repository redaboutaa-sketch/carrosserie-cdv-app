# Documenso Community (AGPL-3.0) avec des textes juridiques adaptés au droit français.
# Aucune fonction n'est modifiée : voir textes.mjs et README.md.
ARG BASE
FROM ${BASE}
COPY textes.mjs /tmp/textes.mjs
RUN node /tmp/textes.mjs /app/apps/remix/build
LABEL org.opencontainers.image.licenses="AGPL-3.0" org.opencontainers.image.source="https://github.com/redaboutaa-sketch/carrosserie-cdv-app/tree/main/deploy/documenso"
