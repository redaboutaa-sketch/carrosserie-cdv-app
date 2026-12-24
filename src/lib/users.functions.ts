import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { allRoles } from "@/lib/roles";
import type { Role } from "@/lib/workshop";
import * as users from "./users.server";

const name = z.string().trim().min(2, "Renseignez le nom de l’utilisateur").max(120);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Adresse e-mail invalide"));
const role = z.enum(allRoles as [Role, ...Role[]]);
const target = z.object({ userId: z.uuid() });

/** Changement de rôle et activation passent directement par les RPC `set_staff_role` et `set_staff_active`. */
export const createUser = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ name, email, role, invite: z.boolean() }).parse(d))
  .handler(({ data, context }) => users.createUser(context, data));

export const updateUser = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => target.extend({ name, email }).parse(d))
  .handler(({ data, context }) => users.updateUser(context, data));

export const inviteUser = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => target.parse(d))
  .handler(({ data, context }) => users.inviteUser(context, data.userId));

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => target.parse(d))
  .handler(({ data, context }) => users.resetUserPassword(context, data.userId));
