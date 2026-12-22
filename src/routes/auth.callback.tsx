import { createFileRoute } from "@tanstack/react-router";
import { safeNext, type LoginReason } from "@/lib/auth/access";

/** Retour OAuth : échange le code (PKCE) contre une session, puis vérifie que le compte est autorisé. */
export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { sessionClient, resolveAccess } = await import("@/lib/auth/session.server");
        const params = new URL(request.url).searchParams;
        const go = (location: string) =>
          new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
        const refuse = (motif: LoginReason) => go(`/connexion?motif=${motif}`);
        const next = safeNext(params.get("suite"));
        const recovery = next === "/reset-password";
        const code = params.get("code");
        // Le détail renvoyé par le fournisseur n'est ni affiché ni journalisé tel quel.
        if (params.has("error") || !code) return refuse(recovery ? "lien" : "google");
        try {
          const client = sessionClient();
          const { error } = await client.auth.exchangeCodeForSession(code);
          if (error) return refuse(recovery ? "lien" : "google");
          if (recovery) return go(next);
          const access = await resolveAccess(client);
          if (access.status === "ok") return go(next);
          await client.auth.signOut({ scope: "local" });
          return refuse(access.status === "unavailable" ? "indisponible" : "refuse");
        } catch {
          return refuse("indisponible");
        }
      },
    },
  },
});
