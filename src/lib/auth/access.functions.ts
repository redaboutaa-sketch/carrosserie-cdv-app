import { createServerFn } from "@tanstack/react-start";
import type { Access } from "./access";

/** Seule fonction serveur appelable sans session : elle ne renvoie que l'état d'accès de l'appelant. */
export const getAccess = createServerFn({ method: "GET" }).handler(async (): Promise<Access> => {
  const { currentAccess } = await import("./session.server");
  return currentAccess();
});
