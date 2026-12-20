// Page de maintenance (503) servie à la place de l'application pendant la bascule. Aucune dépendance.
import { createServer } from "node:http";
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Maintenance · Carrosserie de Vendeville</title><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0"><main style="max-width:32rem;padding:2rem;text-align:center"><h1>Maintenance en cours</h1><p>L’application de l’atelier est temporairement indisponible pendant une mise à jour. Merci de réessayer dans quelques minutes.</p></main></body></html>`;
createServer((_req, res) => { res.writeHead(503, { "content-type": "text/html; charset=utf-8", "retry-after": "600", "cache-control": "no-store" }); res.end(html); })
  .listen(Number(process.env.PORT ?? 3101), process.env.HOST ?? "172.23.0.1");
