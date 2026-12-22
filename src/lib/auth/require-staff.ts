import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeader, setResponseStatus } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function readableJwt(header: string | undefined): boolean {
  const parts = /^Bearer (\S+)$/.exec(header ?? "")?.[1]?.split(".") ?? [];
  if (parts.length !== 3) return false;
  try {
    return parts.slice(0, 2).every((part) => typeof JSON.parse(Buffer.from(part, "base64url").toString()) === "object");
  } catch {
    return false;
  }
}

/** Traduit les refus de `requireSupabaseAuth` (fichier généré) en 401 au lieu d'une erreur 500. */
const unauthorizedStatus = createMiddleware({ type: "function" }).server(async ({ next }) => {
  // Un jeton illisible ferait échouer la bibliothèque avec une erreur 500 : il est refusé avant.
  if (!readableJwt(getRequestHeader("authorization"))) {
    setResponseStatus(401);
    throw new Error("Unauthorized: Invalid token");
  }
  try {
    return await next();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Unauthorized")) setResponseStatus(401);
    throw error;
  }
});

/** À utiliser sur TOUTE fonction serveur métier : jeton valide (401) puis rôle attribué en base (403). */
export const requireStaff = createMiddleware({ type: "function" })
  .middleware([unauthorizedStatus, requireSupabaseAuth])
  .server(async ({ next, context }) => {
    const { data, error } = await context.supabase.rpc("is_staff");
    if (error || data !== true) {
      setResponseStatus(403);
      throw new Error("Accès refusé");
    }
    return next();
  });
