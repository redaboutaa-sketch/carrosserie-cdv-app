import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * Client d'administration des comptes (service_role), utilisé uniquement pour créer, inviter et modifier des comptes
 * APRÈS contrôle des droits de l'appelant par `check_staff_action`. SUPABASE_ADMIN_URL est l'adresse interne de l'API :
 * l'adresse publique refuse /auth/v1/admin et /auth/v1/invite.
 */
export function accountAdmin() {
  const url = process.env["SUPABASE_ADMIN_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) throw new Error("La gestion des comptes n’est pas configurée sur ce serveur.");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(20_000) }) },
  });
}
