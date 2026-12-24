import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { getCookies, getRequestProtocol, setCookie, setResponseHeader } from "@tanstack/react-start/server";
import type { Database } from "@/integrations/supabase/types";
import { AUTH_COOKIE, type Access } from "./access";

const TIMEOUT_MS = 5_000;

/** Client Supabase lié aux cookies de la requête en cours (droits de l'utilisateur, jamais service_role). */
export function sessionClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Configuration Supabase absente");
  // Les cookies posés pendant la requête doivent être relus par la suite (ex. : ouverture puis refus de session).
  const jar = new Map(Object.entries(getCookies()).map(([name, value]) => [name, value ?? ""]));
  return createServerClient<Database>(url, key, {
    cookieOptions: {
      name: AUTH_COOKIE,
      path: "/",
      sameSite: "lax",
      secure: getRequestProtocol({ xForwardedProto: true }) === "https",
    },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) =>
        list.forEach(({ name, value, options }) => {
          if (value) jar.set(name, value);
          else jar.delete(name);
          setCookie(name, value, options);
        }),
    },
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) }),
    },
  });
}

export type SessionClient = ReturnType<typeof sessionClient>;

/** Identité vérifiée auprès du serveur d'authentification, puis rôle lu en base. Tout doute vaut refus. */
export async function resolveAccess(client: SessionClient): Promise<Access> {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    const down = isAuthRetryableFetchError(error) || (error?.status ?? 0) >= 500;
    return { status: down ? "unavailable" : "anonymous" };
  }
  const roles = await client.from("user_roles").select("role").eq("user_id", data.user.id).is("disabled_at", null).limit(1);
  if (roles.error) return { status: "unavailable" };
  const role = roles.data[0]?.role;
  if (!role) return { status: "forbidden" };
  return { status: "ok", userId: data.user.id, email: data.user.email ?? "", role };
}

export async function currentAccess(): Promise<Access> {
  setResponseHeader("Cache-Control", "private, no-store");
  try {
    const client = sessionClient();
    const access = await Promise.race([
      resolveAccess(client),
      new Promise<Access>((resolve) => setTimeout(() => resolve({ status: "unavailable" }), TIMEOUT_MS + 1_000).unref()),
    ]);
    // Compte authentifié mais non autorisé : la session est fermée, pas seulement masquée.
    if (access.status === "forbidden") await client.auth.signOut({ scope: "local" });
    return access;
  } catch (error) {
    console.error("contrôle d’accès impossible", error instanceof Error ? error.message : "erreur");
    return { status: "unavailable" };
  }
}
