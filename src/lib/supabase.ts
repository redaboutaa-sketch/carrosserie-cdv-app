import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/integrations/supabase/types";
import { AUTH_COOKIE } from "@/lib/auth/access";

/**
 * Client Supabase de l'application. La session est portée par des cookies (et non localStorage) afin que le serveur
 * puisse la vérifier avant tout rendu. Ne pas importer `@/integrations/supabase/client` (généré par Lovable) :
 * sa session localStorage est invisible du serveur.
 */
export const supabase = createBrowserClient<Database>(
  import.meta.env["VITE_SUPABASE_URL"] as string,
  import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
  {
    cookieOptions: {
      name: AUTH_COOKIE,
      path: "/",
      sameSite: "lax",
      secure: typeof location !== "undefined" && location.protocol === "https:",
    },
    // Les codes OAuth sont échangés par /auth/callback, côté serveur.
    auth: { detectSessionInUrl: false },
  },
);

let leaving = false;

/** Ferme la session et recharge la page de connexion : tout l'état en mémoire (caches métier) est détruit. */
export async function leaveApp(reason?: "session"): Promise<void> {
  // signOut émet lui-même SIGNED_OUT : une seule sortie à la fois.
  if (leaving) return;
  leaving = true;
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Service injoignable : les cookies sont effacés ci-dessous.
  }
  for (const entry of document.cookie.split("; ")) {
    const name = entry.split("=")[0] ?? "";
    if (name.startsWith(AUTH_COOKIE)) document.cookie = `${name}=; path=/; max-age=0`;
  }
  window.location.replace(reason ? `/connexion?motif=${reason}` : "/connexion");
}
