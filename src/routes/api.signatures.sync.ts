import { createFileRoute } from "@tanstack/react-router";

/** Contrôle périodique des signatures, appelé par le minuteur systemd du serveur. */
export const Route = createFileRoute("/api/signatures/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { documensoConfig, sameSecret } = await import("@/lib/documenso.server");
        const config = documensoConfig();
        if (!config) return new Response(null, { status: 404 });
        if (!sameSecret(request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null, config.syncSecret)) return new Response(null, { status: 401 });
        const { reconcileSignatures } = await import("@/lib/signature.server");
        try {
          return Response.json(await reconcileSignatures(), { headers: { "Cache-Control": "no-store" } });
        } catch {
          return new Response(null, { status: 503 });
        }
      },
    },
  },
});
