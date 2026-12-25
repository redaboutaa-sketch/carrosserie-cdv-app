import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { accountAdmin } from "@/lib/auth/admin.server";
import type { StaffAccount } from "@/lib/roles";
import type { Role } from "@/lib/workshop";

/** `supabase` porte les droits de l'appelant : la base décide de ce qu'il peut faire. */
type Caller = { supabase: SupabaseClient<Database>; userId: string };
type Result = { ok: true; message: string; userId?: string };

/** Contrôle des droits par la base AVANT tout usage du client d'administration. */
async function authorize(caller: Caller, userId?: string, role?: Role) {
  const { error } = await caller.supabase.rpc("check_staff_action", {
    ...(userId ? { p_user: userId } : {}),
    ...(role ? { p_role: role } : {}),
  });
  if (error) throw new Error(error.message);
}

async function accounts(caller: Caller): Promise<StaffAccount[]> {
  const { data, error } = await caller.supabase.rpc("list_staff");
  if (error) throw new Error(error.message);
  return data as StaffAccount[];
}

async function manageable(caller: Caller, userId: string) {
  await authorize(caller, userId);
  const account = (await accounts(caller)).find((a) => a.id === userId);
  if (!account) throw new Error("Utilisateur introuvable");
  return account;
}

function mailError(error: { code?: string | undefined; status?: number | undefined; message: string }): Error {
  console.error("gestion des comptes", error.status ?? "", error.code ?? error.message);
  if (error.code === "email_exists") return new Error("Un compte existe déjà avec cette adresse e-mail.");
  if (error.code === "over_email_send_rate_limit" || error.status === 429)
    return new Error("Un e-mail vient d’être envoyé. Patientez une minute avant de réessayer.");
  if (error.code === "email_address_invalid" || error.code === "validation_failed") return new Error("Adresse e-mail invalide.");
  return new Error("Le service de comptes ou d’e-mail n’a pas répondu correctement. Réessayez dans quelques minutes.");
}

async function log(caller: Caller, userId: string, action: "invitation" | "reinitialisation" | "email", note = "") {
  const { error } = await accountAdmin()
    .from("role_changes")
    .insert({ user_id: userId, actor_id: caller.userId, action, note: note.slice(0, 300) });
  if (error) console.error("journal des comptes", error.message);
}

export async function createUser(caller: Caller, p: { name: string; email: string; role: Role; invite: boolean }): Promise<Result> {
  await authorize(caller, undefined, p.role);
  if ((await accounts(caller)).some((a) => a.email.toLowerCase() === p.email))
    throw new Error("Un compte existe déjà avec cette adresse e-mail.");
  const auth = accountAdmin().auth.admin;
  // Aucun mot de passe : la personne choisit le sien avec le lien à usage unique reçu par e-mail.
  const { data, error } = p.invite
    ? await auth.inviteUserByEmail(p.email, { data: { display_name: p.name } })
    : await auth.createUser({ email: p.email, user_metadata: { display_name: p.name } });
  if (error) throw mailError(error);
  const granted = await caller.supabase.rpc("set_staff_role", { p_user: data.user.id, p_role: p.role });
  if (granted.error) {
    await auth.deleteUser(data.user.id);
    throw new Error(granted.error.message);
  }
  if (p.invite) await log(caller, data.user.id, "invitation");
  return { ok: true, userId: data.user.id, message: p.invite ? `Compte créé, invitation envoyée à ${p.email}` : "Compte créé, sans invitation pour l’instant" };
}

export async function updateUser(caller: Caller, p: { userId: string; name: string; email: string }): Promise<Result> {
  const account = await manageable(caller, p.userId);
  let invited = false;
  const newEmail = p.email !== account.email.toLowerCase();
  if (newEmail) {
    if ((await accounts(caller)).some((a) => a.id !== p.userId && a.email.toLowerCase() === p.email))
      throw new Error("Un compte existe déjà avec cette adresse e-mail.");
    const confirmed = account.status === "actif" || !!account.last_sign_in_at;
    const { error } = await accountAdmin().auth.admin.updateUserById(p.userId, {
      email: p.email,
      ...(confirmed ? { email_confirm: true } : {}),
    });
    if (error) throw mailError(error);
    await log(caller, p.userId, "email", `${account.email} → ${p.email}`);
    // Une nouvelle invitation annule le lien parti à l'ancienne adresse.
    if (account.status === "invitation" && account.invited_at) {
      const again = await accountAdmin().auth.admin.inviteUserByEmail(p.email);
      if (again.error) throw mailError(again.error);
      await log(caller, p.userId, "invitation");
      invited = true;
    }
  }
  const renamed = await caller.supabase.rpc("rename_staff", { p_user: p.userId, p_name: p.name });
  if (renamed.error) throw new Error(renamed.error.message);
  return {
    ok: true,
    message: invited ? `Compte modifié, nouvelle invitation envoyée à ${p.email}` : "Compte modifié",
  };
}

export async function inviteUser(caller: Caller, userId: string): Promise<Result> {
  const account = await manageable(caller, userId);
  if (account.status === "desactive") throw new Error("Réactivez d’abord ce compte.");
  if (account.status === "actif") throw new Error("Ce compte est déjà actif : utilisez la réinitialisation du mot de passe.");
  if (!account.role) throw new Error("Attribuez d’abord un rôle à ce compte.");
  const { error } = await accountAdmin().auth.admin.inviteUserByEmail(account.email);
  if (error) throw mailError(error);
  await log(caller, userId, "invitation");
  return { ok: true, message: `Invitation envoyée à ${account.email}` };
}

export async function resetUserPassword(caller: Caller, userId: string): Promise<Result> {
  const account = await manageable(caller, userId);
  if (account.status !== "actif") throw new Error("La réinitialisation est réservée aux comptes actifs.");
  const { error } = await accountAdmin().auth.resetPasswordForEmail(account.email);
  if (error) throw mailError(error);
  await log(caller, userId, "reinitialisation");
  return { ok: true, message: `Lien de réinitialisation envoyé à ${account.email}` };
}
