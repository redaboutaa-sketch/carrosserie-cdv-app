import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { loginMessages } from "@/lib/auth/access";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/reset-password")({
  validateSearch: z.object({
    token_hash: z.string().max(300).optional().catch(undefined),
    type: z.enum(["recovery", "invite"]).optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "Mot de passe · Carrosserie de Vendeville" },
      { name: "description", content: "Choisissez le mot de passe de votre compte atelier." },
    ],
  }),
  component: ResetPassword,
});

/**
 * Deux entrées : lien d'e-mail avec `token_hash` (réinitialisation ou invitation, utilisable sur un autre appareil),
 * ou session de récupération déjà ouverte par /auth/callback. Le jeton n'est consommé qu'à la validation du
 * formulaire : un antivirus de messagerie qui ouvre le lien ne l'invalide pas.
 */
function ResetPassword() {
  const search = Route.useSearch();
  const [token] = useState(search.token_hash && search.type ? { token_hash: search.token_hash, type: search.type } : null);
  const [ready, setReady] = useState<boolean | null>(token ? true : null);
  const [verified, setVerified] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (token) window.history.replaceState(window.history.state, "", "/reset-password");
    else void supabase.auth.getSession().then(({ data }) => setReady(!!data.session));
  }, [token]);

  async function submit(form: FormData) {
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirmation") ?? "")) return setError("Les deux mots de passe sont différents.");
    setPending(true);
    setError("");
    try {
      if (token && !verified) {
        const { error: invalid } = await supabase.auth.verifyOtp(token);
        if (invalid) return setError(loginMessages.lien);
        setVerified(true);
      }
      const { error: failure } = await supabase.auth.updateUser({ password });
      if (failure) return setError("Le mot de passe n’a pas pu être enregistré. Choisissez-en un autre, plus robuste.");
      await supabase.auth.signOut({ scope: "others" });
      window.location.replace("/");
    } catch {
      setError(loginMessages.indisponible);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title={search.type === "invite" ? "Choisir votre mot de passe" : "Nouveau mot de passe"}>
      {error && <p className="auth-message error" role="alert">{error}</p>}
      {ready === false && <p className="auth-message">Ouvrez le lien reçu par e-mail pour choisir votre mot de passe.</p>}
      {ready && (
        <form
          method="post"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <label className="form-field">
            <span>Nouveau mot de passe (8 caractères minimum)</span>
            <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
          </label>
          <label className="form-field">
            <span>Confirmation</span>
            <input name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
          </label>
          <button className="button primary full" disabled={pending}>
            {pending ? "Veuillez patienter…" : "Enregistrer mon mot de passe"}
          </button>
        </form>
      )}
      <div className="login-links">
        <Link to="/connexion" className="text-button">Retour à la connexion</Link>
      </div>
    </AuthCard>
  );
}
