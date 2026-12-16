import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";

// Joint la session de l’utilisateur à chaque appel serveur, en en-tête de requête.
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return next(
      session?.access_token ? { headers: { Authorization: `Bearer ${session.access_token}` } } : {},
    );
  },
);
