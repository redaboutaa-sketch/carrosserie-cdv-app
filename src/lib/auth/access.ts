import type { Role } from "@/lib/workshop";

/** Résultat du contrôle d'accès, calculé côté serveur à chaque navigation. */
export type Access =
  | { status: "ok"; userId: string; email: string; role: Role }
  | { status: "anonymous" | "forbidden" | "unavailable" };

export type LoginReason = "session" | "refuse" | "indisponible" | "google" | "lien";

export const AUTH_COOKIE = "cdv-auth";
export const LOGIN_PATH = "/connexion";

/** Seules pages rendues sans session. Toute autre route, même future, est protégée par défaut. */
const PUBLIC_PATHS = new Set([LOGIN_PATH, "/reset-password", "/auth/callback"]);

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname);
}

/** N'accepte qu'un chemin interne : bloque les redirections ouvertes (//hôte, /\hôte, https:, javascript:…). */
export function safeNext(value: unknown): string {
  // eslint-disable-next-line no-control-regex
  if (typeof value !== "string" || !value.startsWith("/") || /[\\\u0000-\u001f]/.test(value)) return "/";
  const base = "https://interne.invalid";
  try {
    const url = new URL(value, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return "/";
    if (url.pathname === LOGIN_PATH || url.pathname.startsWith("/auth/")) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

export function reasonFor(status: Exclude<Access["status"], "ok">): LoginReason | undefined {
  return status === "forbidden" ? "refuse" : status === "unavailable" ? "indisponible" : undefined;
}

export const loginMessages: Record<LoginReason, string> = {
  session: "Votre session a expiré. Reconnectez-vous.",
  refuse: "Accès refusé : ce compte n’est pas autorisé. Adressez-vous au responsable de l’atelier.",
  indisponible: "Le service d’authentification est momentanément indisponible. Réessayez dans quelques minutes.",
  google: "La connexion avec Google n’a pas abouti, ou ce compte n’est pas autorisé.",
  lien: "Ce lien n’est plus valable. Demandez-en un nouveau.",
};
