import { supabase } from "@/integrations/supabase/client";

/**
 * Connexion OAuth selon l'hébergement :
 *  - VITE_AUTH_MODE=lovable (défaut) : courtier OAuth Lovable Cloud (comportement d'origine, chargé à la demande).
 *  - VITE_AUTH_MODE=supabase : OAuth natif de l'instance Supabase (self-hosted), sans Lovable.
 * VITE_AUTH_GOOGLE_ENABLED=true affiche Google en mode supabase (le fournisseur doit être configuré dans GoTrue).
 */
export type SocialProvider = "google" | "lovable";

export const authMode: "lovable" | "supabase" =
  import.meta.env["VITE_AUTH_MODE"] === "supabase" ? "supabase" : "lovable";

export function availableSocialProviders(): SocialProvider[] {
  if (authMode === "lovable") return ["google", "lovable"];
  return import.meta.env["VITE_AUTH_GOOGLE_ENABLED"] === "true" ? ["google"] : [];
}

export async function signInWithSocial(
  provider: SocialProvider,
  redirectTo: string,
): Promise<{ error?: Error | null; redirected?: boolean }> {
  if (authMode === "lovable") {
    const { lovable } = await import("@/integrations/lovable");
    return lovable.auth.signInWithOAuth(provider, { redirect_uri: redirectTo });
  }
  if (provider !== "google") return { error: new Error("Fournisseur non disponible") };
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
  return { error, redirected: !error };
}
