import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";

export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return next({
      sendContext: session?.access_token
        ? { headers: { Authorization: `Bearer ${session.access_token}` } }
        : {},
    });
  },
);
