import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "@/lib/supabase";

// Joint la session de l’utilisateur à chaque appel serveur, en en-tête de requête.
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    // Pendant le rendu serveur, la session est lue dans les cookies de la requête (session.server.ts).
    if (typeof window === "undefined") return next();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return next(
      session?.access_token ? { headers: { Authorization: `Bearer ${session.access_token}` } } : {},
    );
  },
);
