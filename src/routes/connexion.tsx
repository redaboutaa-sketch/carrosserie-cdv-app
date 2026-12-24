import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { getAccess } from "@/lib/auth/access.functions";
import { loginMessages, safeNext } from "@/lib/auth/access";
import { googleEnabled, signInWithGoogle } from "@/lib/auth-providers";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/connexion")({
  validateSearch: z.object({
    motif: z.enum(["session", "refuse", "indisponible", "google", "lien"]).optional().catch(undefined),
    suite: z.string().max(500).optional().catch(undefined),
  }),
  beforeLoad: async ({ search }) => {
    if (search.motif) return;
    const access = await getAccess().catch(() => null);
    if (access?.status === "ok") throw redirect({ href: safeNext(search.suite) });
  },
  head: () => ({
    meta: [
      { title: "Connexion · Carrosserie de Vendeville" },
      { name: "description", content: "Espace professionnel réservé aux collaborateurs autorisés." },
    ],
  }),
  component: Login,
});

function GoogleIcon() {
  return (
    <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

function Login() {
  const { motif, suite } = Route.useSearch();
  const [forgot, setForgot] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(motif ? loginMessages[motif] : "");
  const [info, setInfo] = useState("");

  async function submit(form: FormData) {
    const email = String(form.get("email") ?? "").trim();
    setPending(true);
    setError("");
    setInfo("");
    try {
      if (forgot) {
        // Réponse identique que le compte existe ou non.
        await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/callback?suite=/reset-password`,
        });
        setInfo("Si ce compte existe, un lien de réinitialisation vient d’être envoyé.");
        return;
      }
      const { error: failure } = await Promise.race([
        supabase.auth.signInWithPassword({ email, password: String(form.get("password") ?? "") }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("délai dépassé")), 8_000)),
      ]);
      if (failure) {
        setError(
          !failure.status || failure.status >= 500
            ? loginMessages.indisponible
            : failure.status === 429
              ? "Trop de tentatives. Patientez quelques minutes."
              : "Adresse e-mail ou mot de passe incorrect.",
        );
        return;
      }
      // Rechargement complet : le serveur vérifie la session et le rôle avant tout rendu.
      window.location.assign(safeNext(suite));
    } catch {
      setError(loginMessages.indisponible);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title={forgot ? "Mot de passe oublié" : "Connexion"}>
      {error && <p className="auth-message error" role="alert">{error}</p>}
      {info && <p className="auth-message" role="status">{info}</p>}
      {/* method="post" : sans JavaScript, le mot de passe ne part jamais dans l'URL. */}
      <form
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        <label className="form-field">
          <span>Adresse e-mail</span>
          <input type="email" name="email" autoComplete="username" required maxLength={254} />
        </label>
        {!forgot && (
          <label className="form-field">
            <span>Mot de passe</span>
            <input type="password" name="password" autoComplete="current-password" required maxLength={128} />
          </label>
        )}
        <button className="button primary full" disabled={pending}>
          {pending ? "Veuillez patienter…" : forgot ? "Envoyer le lien" : "Se connecter"}
        </button>
      </form>
      {!forgot && googleEnabled && (
        <>
          <div className="login-divider">ou</div>
          <button
            type="button"
            className="button google-button full"
            onClick={async () => {
              setError("");
              if (await signInWithGoogle()) setError(loginMessages.google);
            }}
          >
            <GoogleIcon /> Se connecter avec Google
          </button>
        </>
      )}
      <div className="login-links">
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setForgot(!forgot);
            setError("");
            setInfo("");
          }}
        >
          {forgot ? "Retour à la connexion" : "Mot de passe oublié"}
        </button>
      </div>
    </AuthCard>
  );
}
