import { supabase } from "@/lib/supabase";

/** Google n'est proposé que si le fournisseur est réellement configuré dans Supabase Auth (GoTrue). */
export const googleEnabled = import.meta.env["VITE_AUTH_GOOGLE_ENABLED"] === "true";

/** OAuth natif Supabase (PKCE + state gérés par le SDK et GoTrue) ; retour sur /auth/callback. */
export async function signInWithGoogle(): Promise<Error | null> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/auth/callback`, queryParams: { prompt: "select_account" } },
  });
  return error;
}
