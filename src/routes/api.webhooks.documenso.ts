import { createFileRoute } from "@tanstack/react-router";

const answer = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
const MAX_BODY = 512 * 1024;

/** Notifications de Documenso. Le contenu reçu n’est ni cru ni journalisé (il contient des liens de signature). */
export const Route = createFileRoute("/api/webhooks/documenso")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { documensoConfig, sameSecret } = await import("@/lib/documenso.server");
        const config = documensoConfig();
        if (!config) return answer(404);
        if (!sameSecret(request.headers.get("x-documenso-secret"), config.webhookSecret)) return answer(401);
        if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return answer(413);
        const raw = await request.text();
        if (raw.length > MAX_BODY) return answer(413);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          return answer(400);
        }
        try {
          const { receiveWebhook } = await import("@/lib/signature.server");
          return answer((await receiveWebhook(body)) === "accepted" ? 202 : 204);
        } catch {
          // Documenso retentera ; le contrôle périodique couvre le reste.
          return answer(503);
        }
      },
    },
  },
});
