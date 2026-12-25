/**
 * Droits de chaque rôle contre un Supabase JETABLE (jamais la production). Voir selfhosted.integration.test.ts.
 * Les appels passent par l'API publique avec le jeton de chaque compte, comme le ferait un appel direct hors interface.
 */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `r${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);

async function account(label: string, role?: Role) {
  const email = `${label}-${run}@example.test`;
  const { data, error } = await admin().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: `Fictif ${label}` } });
  if (error) throw error;
  if (role) {
    const granted = await admin().from("user_roles").insert({ user_id: data.user.id, role });
    if (granted.error) throw granted.error;
  }
  const client = createClient(URL, ANON, opts);
  const signed = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signed.error) throw signed.error;
  return { id: data.user.id, email, client };
}
type Account = Awaited<ReturnType<typeof account>>;

describe.skipIf(!(URL && ANON && SERVICE))("RBAC : droits réels de chaque rôle", { timeout: 30_000 }, () => {
  const by = {} as Record<Role, Account>;
  let caseId = "", otherCase = "", taskId = "", customerId = "";
  const roles: Role[] = ["super_admin", "responsable", "accueil", "administratif", "chef_atelier", "technicien", "carrossier", "peintre"];
  const technicians: Role[] = ["technicien", "carrossier", "peintre"];
  /** Rôles pour lesquels l'opération est acceptée. */
  async function allowed(op: (a: Account, role: Role) => PromiseLike<{ error: unknown }>) {
    const ok: Role[] = [];
    for (const role of roles) if (!(await op(by[role], role)).error) ok.push(role);
    return ok;
  }
  async function readers(table: string, id: string) {
    const ok: Role[] = [];
    for (const role of roles) if ((await by[role].client.from(table).select("id").eq("id", id)).data?.length) ok.push(role);
    return ok;
  }

  beforeAll(async () => {
    for (const role of roles) by[role] = await account(role, role);
    const db = admin();
    const customer = await db.from("customers").insert({ name: "Client Fictif" }).select("id").single();
    if (customer.error) throw customer.error;
    customerId = customer.data.id;
    const cases = await db.from("cases").insert([
      { plate: "RB-001-AC", brand: "Marque", model: "A", client_name: "Client Fictif", reception_waived_at: new Date().toISOString(), quote_validated_at: new Date().toISOString() },
      { plate: "RB-002-AC", brand: "Marque", model: "B", client_name: "Client Fictif", reception_waived_at: new Date().toISOString(), quote_validated_at: new Date().toISOString() },
    ]).select("id");
    if (cases.error) throw cases.error;
    caseId = cases.data[0]!.id;
    otherCase = cases.data[1]!.id;
    const task = await db.from("tasks").insert({ case_id: caseId, title: "Peinture fictive", category: "Peinture", assignee_id: by.peintre.id }).select("id").single();
    if (task.error) throw task.error;
    taskId = task.data.id;
  }, 60_000);

  it("clients : accueil et administration écrivent, chef d’atelier lit", async () => {
    expect(await readers("customers", customerId)).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier"]);
    expect(await allowed((a) => a.client.rpc("save_customer", { p_data: { name: "Client Fictif" }, p_id: customerId }))).toEqual(["super_admin", "responsable", "accueil", "administratif"]);
  });

  it("dossiers : l’encadrement et l’accueil les voient tous, les techniciens uniquement les leurs", async () => {
    expect(await readers("cases", otherCase)).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier"]);
    expect(await readers("cases", caseId)).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier", "peintre"]);
    expect(await allowed((a) => a.client.rpc("edit_case", { p_id: caseId, p_data: { notes: "x" } }))).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier"]);
    // Un dossier est toujours relié : la fiche du véhicule existe d’abord.
    const car = await admin().from("vehicles").upsert({ customer_id: customerId, plate: "RB-003-AC", brand: "M", model: "C" }, { onConflict: "plate_key" });
    expect(car.error).toBeNull();
    const create = { p_action: "create", p_data: { plate: "RB-003-AC", brand: "M", model: "C", client_name: "Client Fictif" } };
    expect(await allowed((a) => a.client.rpc("case_action", create))).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier"]);
  });

  it("rendez-vous : planifiés par l’accueil et l’encadrement", async () => {
    expect(await allowed((a) => a.client.rpc("plan_task", { p_id: taskId, p_data: { planned_start: "2027-01-11T09:00:00Z" } }))).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier"]);
  });

  it("affectation : administration et chef d’atelier, y compris par le planning ou la création", async () => {
    const lead: Role[] = ["super_admin", "responsable", "chef_atelier"];
    expect(await allowed((a) => a.client.rpc("edit_task", { p_id: taskId, p_data: { assignee_id: by.peintre.id } }))).toEqual(lead);
    const viaPlan = await by.accueil.client.rpc("plan_task", { p_id: taskId, p_data: { assignee_id: by.carrossier.id } });
    expect(viaPlan.error?.message).toContain("affectation est réservée");
    const add = (id?: string) => ({ p_action: "task_add", p_id: otherCase, p_data: { title: "Tôlerie fictive", category: "Carrosserie", ...(id ? { assignee_id: id } : {}) } });
    expect(await allowed((a) => a.client.rpc("case_action", add(by.carrossier.id)))).toEqual(lead);
    expect((await by.accueil.client.rpc("case_action", add())).error).toBeNull();
    // Seul un technicien peut être affecté.
    expect((await by.chef_atelier.client.rpc("edit_task", { p_id: taskId, p_data: { assignee_id: by.accueil.id } })).error?.message).toContain("Choisissez un technicien");
  });

  it("mise à jour d’une intervention : encadrement et personne affectée", async () => {
    const update = { p_action: "task_status", p_id: taskId, p_data: { status: "En cours de réparation" } };
    expect(await allowed((a) => a.client.rpc("case_action", update))).toEqual(["super_admin", "responsable", "chef_atelier", "peintre"]);
  });

  it("devis : service administratif et administration ; rentabilité : administration ; lecture des devis pour l’accueil", async () => {
    const quote = await by.responsable.client.rpc("quote_action", {
      p_action: "save", p_id: null as never,
      p_data: { case_id: caseId, customer_name: "Client Fictif", lines: [{ kind: "Main-d’œuvre", label: "Fictif", qty: 1, unit_price: 10 }], vat_rate: 20 },
    });
    expect(quote.error).toBeNull();
    expect(await readers("quotes", quote.data as string)).toEqual(["super_admin", "responsable", "accueil", "administratif"]);
    expect(await allowed((a) => a.client.rpc("quote_action", { p_action: "refuse", p_id: quote.data as string, p_data: {} }))).toEqual(["super_admin"]);
    for (const role of ["accueil", "chef_atelier", ...technicians] as Role[])
      expect((await by[role].client.rpc("quote_action", { p_action: "save", p_id: null as never, p_data: {} })).error?.message, role).toContain("réservés au service administratif");
    expect(await allowed((a) => a.client.rpc("profitability_report", { p_from: "2026-01-01", p_to: "2026-12-31" }))).toEqual(["super_admin", "responsable"]);
    // Le service administratif prépare un devis, sans jamais lire les coûts ni les objectifs.
    const own = await by.administratif.client.rpc("quote_action", {
      p_action: "save", p_id: null as never,
      p_data: { case_id: caseId, customer_name: "Client Fictif", lines: [{ kind: "Main-d’œuvre", label: "Fictif", qty: 1, unit_price: 10 }], vat_rate: 20 },
    });
    expect(own.error).toBeNull();
    for (const [table, row] of [["fixed_costs", { label: "Loyer fictif", monthly_amount: 1, start_month: "2026-01-01" }], ["labor_costs", { person_id: by.peintre.id, hourly_cost: 1, effective_from: "2026-01-01" }]] as const) {
      const added = await admin().from(table).insert(row).select("id").single();
      expect(added.error?.message ?? "", table).toBe("");
      expect(await readers(table, added.data!.id as string), table).toEqual(["super_admin", "responsable"]);
    }
    for (const [fn, args] of [["save_company_settings", { p_data: {} }], ["save_service_rate", { p_data: {} }], ["save_objective", { p_data: {} }], ["save_labor_cost", { p_data: {} }], ["save_fixed_cost", { p_id: null, p_data: {} }], ["authorize_return", { p_case: caseId, p_reason: "Essai fictif" }]] as const)
      expect((await by.administratif.client.rpc(fn, args as never)).error?.message ?? "accepté", fn).toMatch(/réserv/i);
  });

  it("originaux d’expertise : administration et accueil ; les photos restent visibles des personnes affectées", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.4 fictif");
    const files = [`${caseId}/expertises/${run}.pdf`, `${caseId}/${run}.pdf`];
    for (const f of files) expect((await by.responsable.client.storage.from("dossiers").upload(f, pdf, { contentType: "application/pdf" })).error).toBeNull();
    const open = (f: string) => allowed((a) => a.client.storage.from("dossiers").createSignedUrl(f, 60));
    expect(await open(files[0]!)).toEqual(["super_admin", "responsable", "accueil", "administratif"]);
    expect(await open(files[1]!)).toEqual(["super_admin", "responsable", "accueil", "administratif", "chef_atelier", "peintre"]);
  });

  it("comptes : seuls les administrateurs les listent ; le journal leur est réservé", async () => {
    expect(await allowed((a) => a.client.rpc("list_staff"))).toEqual(["super_admin", "responsable"]);
    for (const role of ["accueil", "administratif", "chef_atelier", ...technicians] as Role[]) {
      expect((await by[role].client.from("role_changes").select("id")).data ?? [], role).toEqual([]);
      expect((await by[role].client.from("user_roles").select("user_id")).data?.map((r) => r.user_id), role).toEqual([by[role].id]);
    }
    expect((await createClient(URL, ANON, opts).rpc("list_staff")).error).not.toBeNull();
  });

  it("aucune élévation de privilèges", async () => {
    const cible = await account("cible", "accueil");
    // Rôles non administrateurs : aucune gestion de compte.
    for (const role of ["accueil", "administratif", "chef_atelier", ...technicians] as Role[]) {
      expect((await by[role].client.rpc("set_staff_role", { p_user: cible.id, p_role: "peintre" })).error, role).not.toBeNull();
      expect((await by[role].client.rpc("set_staff_role", { p_user: by[role].id, p_role: "super_admin" })).error, role).not.toBeNull();
      expect((await by[role].client.rpc("set_staff_active", { p_user: cible.id, p_active: false })).error, role).not.toBeNull();
      expect((await by[role].client.rpc("rename_staff", { p_user: cible.id, p_name: "Intrus" })).error, role).not.toBeNull();
    }
    // Administrateur : comptes opérationnels seulement.
    const a = by.responsable.client;
    expect((await a.rpc("set_staff_role", { p_user: cible.id, p_role: "carrossier" })).error).toBeNull();
    for (const p_role of ["responsable", "super_admin"]) {
      expect((await a.rpc("set_staff_role", { p_user: cible.id, p_role })).error?.message).toContain("Super Admin");
      expect((await a.rpc("set_staff_role", { p_user: by.responsable.id, p_role })).error?.message).toContain("votre propre compte");
      expect((await a.rpc("check_staff_action", { p_user: null as never, p_role })).error?.message).toContain("Super Admin");
    }
    expect((await a.rpc("set_staff_role", { p_user: by.super_admin.id, p_role: "peintre" })).error?.message).toContain("Super Admin");
    expect((await a.rpc("set_staff_active", { p_user: by.super_admin.id, p_active: false })).error?.message).toContain("Super Admin");
    expect((await a.rpc("rename_staff", { p_user: by.super_admin.id, p_name: "Intrus" })).error?.message).toContain("Super Admin");
    // Écritures directes dans les tables, sans passer par les fonctions.
    for (const role of roles) {
      const c = by[role].client;
      expect((await c.from("user_roles").insert({ user_id: cible.id, role: "super_admin" })).error, role).not.toBeNull();
      expect((await c.from("user_roles").update({ role: "super_admin" }).eq("user_id", by[role].id)).error, role).not.toBeNull();
      expect((await c.from("role_changes").insert({ user_id: cible.id })).error, role).not.toBeNull();
      expect((await c.from("role_changes").delete().eq("user_id", cible.id)).error, role).not.toBeNull();
    }
    expect((await a.rpc("list_staff")).data?.find((r: { id: string }) => r.id === by.super_admin.id)?.manageable).toBe(false);
  });

  it("les fonctions serveur contrôlent l’appelant avant d’utiliser la clé d’administration", async () => {
    process.env["SUPABASE_ADMIN_URL"] = URL;
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = SERVICE;
    const users = await import("@/lib/users.server");
    const caller = (role: Role) => ({ supabase: by[role].client as never, userId: by[role].id });
    const input = (role: Role) => ({ name: "Intrus Fictif", email: `intrus-${role}-${run}@example.test`, role, invite: false });
    for (const role of ["accueil", "administratif", "chef_atelier", ...technicians] as Role[]) {
      await expect(users.createUser(caller(role), input("peintre")), role).rejects.toThrow("Réservé à l’administrateur");
      await expect(users.resetUserPassword(caller(role), by.peintre.id), role).rejects.toThrow("Réservé à l’administrateur");
    }
    for (const role of ["responsable", "super_admin"] as Role[])
      await expect(users.createUser(caller("responsable"), input(role))).rejects.toThrow("Super Admin");
    await expect(users.updateUser(caller("responsable"), { userId: by.super_admin.id, name: "Intrus", email: "intrus@example.test" })).rejects.toThrow("Super Admin");
    await expect(users.resetUserPassword(caller("responsable"), by.super_admin.id)).rejects.toThrow("Super Admin");
    const created = await users.createUser(caller("responsable"), input("carrossier"));
    expect(created.message).toContain("sans invitation");
    await expect(users.createUser(caller("responsable"), input("carrossier"))).rejects.toThrow("existe déjà");
    const list = await by.responsable.client.rpc("list_staff");
    const mine = list.data.filter((r: { email: string }) => r.email.startsWith("intrus-") && r.email.includes(run));
    expect(mine.map((r: { role: string; status: string }) => [r.role, r.status])).toEqual([["carrossier", "invitation"]]);
  });

  it("l’API d’administration des comptes refuse un jeton d’utilisateur, même Super Admin", async () => {
    const session = (await by.super_admin.client.auth.getSession()).data.session!;
    const res = await fetch(`${URL}/auth/v1/admin/users`, { headers: { apikey: ANON, Authorization: `Bearer ${session.access_token}` } });
    expect([401, 403]).toContain(res.status);
  });

  it("désactivation : accès coupé tout de suite, connexion et renouvellement refusés, historique conservé", async () => {
    const parti = await account("parti", "chef_atelier");
    const session = (await parti.client.auth.getSession()).data.session!;
    expect((await parti.client.from("cases").select("id").eq("id", caseId)).data).toHaveLength(1);
    expect((await by.responsable.client.rpc("set_staff_active", { p_user: parti.id, p_active: false })).error).toBeNull();
    // Jeton d'accès encore valide une heure : la base refuse déjà.
    expect((await parti.client.from("cases").select("id")).data).toEqual([]);
    expect((await parti.client.rpc("is_staff")).data).toBe(false);
    expect((await parti.client.rpc("search_cases", { p_query: "" })).error).not.toBeNull();
    expect((await parti.client.from("profiles").update({ display_name: "x" }).eq("id", parti.id).select("id")).data ?? []).toEqual([]);
    expect((await parti.client.auth.getUser(session.access_token)).error).not.toBeNull();
    expect((await parti.client.auth.refreshSession({ refresh_token: session.refresh_token })).error).not.toBeNull();
    expect((await createClient(URL, ANON, opts).auth.signInWithPassword({ email: parti.email, password: PASSWORD })).error?.code).toBe("user_banned");
    // Un lien de réinitialisation demandé après coup n'ouvre pas de session.
    const link = await admin().auth.admin.generateLink({ type: "recovery", email: parti.email });
    if (!link.error) {
      const guest = createClient(URL, ANON, opts);
      const opened = await guest.auth.verifyOtp({ type: "recovery", token_hash: link.data.properties.hashed_token });
      expect(opened.data.session).toBeNull();
    }
    expect((await admin().from("profiles").select("display_name").eq("id", parti.id).single()).data?.display_name).toBe("Fictif parti");
    // Réactivation : même rôle, connexion possible.
    expect((await by.responsable.client.rpc("set_staff_active", { p_user: parti.id, p_active: true })).error).toBeNull();
    const back = createClient(URL, ANON, opts);
    expect((await back.auth.signInWithPassword({ email: parti.email, password: PASSWORD })).error).toBeNull();
    expect((await back.rpc("my_role")).data).toBe("chef_atelier");
    const history = await by.responsable.client.from("role_changes").select("action,actor_id").eq("user_id", parti.id).order("created_at");
    expect(history.data).toEqual([
      { action: "desactivation", actor_id: by.responsable.id },
      { action: "reactivation", actor_id: by.responsable.id },
    ]);
  });

  it("désactivation : le chronomètre en cours s’arrête et le temps passé est conservé", async () => {
    const mecano = await account("chrono", "technicien");
    const task = await admin().from("tasks").insert({ case_id: caseId, title: "Chrono fictif", category: "Mécanique", assignee_id: mecano.id }).select("id").single();
    expect(task.error).toBeNull();
    const started = await admin().from("tasks").update({ timer_started_at: new Date(Date.now() - 600_000).toISOString() }).eq("id", task.data!.id);
    expect(started.error).toBeNull();
    expect((await by.responsable.client.rpc("set_staff_active", { p_user: mecano.id, p_active: false })).error).toBeNull();
    const after = await admin().from("tasks").select("timer_started_at,worked_seconds").eq("id", task.data!.id).single();
    expect(after.data?.timer_started_at).toBeNull();
    expect(after.data?.worked_seconds).toBeGreaterThanOrEqual(595);
  });

  it("le dernier Super Admin actif est protégé, même hors de l’application", async () => {
    const second = await account("second", "super_admin");
    expect((await second.client.rpc("set_staff_role", { p_user: second.id, p_role: "accueil" })).error).not.toBeNull();
    // Les Super Admin des autres jeux d'essai sont écartés un à un ; `second` reste seul.
    const others = await admin().from("user_roles").select("user_id").eq("role", "super_admin").neq("user_id", second.id);
    for (const o of others.data ?? []) expect((await second.client.rpc("set_staff_role", { p_user: o.user_id, p_role: "responsable" })).error).toBeNull();
    const last = "dernier Super Admin";
    expect((await admin().from("user_roles").update({ disabled_at: new Date().toISOString() }).eq("user_id", second.id)).error?.message).toContain(last);
    expect((await admin().from("user_roles").update({ role: "accueil" }).eq("user_id", second.id)).error?.message).toContain(last);
    expect((await admin().from("user_roles").delete().eq("user_id", second.id)).error?.message).toContain(last);
    expect((await admin().auth.admin.deleteUser(second.id)).error).not.toBeNull();
    expect((await second.client.rpc("my_role")).data).toBe("super_admin");
  });
});
