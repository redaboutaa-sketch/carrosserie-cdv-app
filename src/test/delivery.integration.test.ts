/** Contrôle réutilisé à la sortie, espace Livraison, clôture administrative. Supabase JETABLE uniquement. */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";
import { accord, complete, finalize, fullVehicle, goodChecks, person } from "./flow";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `g${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["accueil", "administratif", "chef_atelier", "technicien", "responsable"] as const;
type Who = (typeof who)[number];

describe.skipIf(!(URL && ANON && SERVICE))("livraison et clôture", { timeout: 30_000 }, () => {
  const by = {} as Record<Who, ReturnType<typeof admin>>;
  const ids = {} as Record<Who, string>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  let n = 0;
  const plate = () => `${run}-${++n}`.toUpperCase();
  const full = { at: "2026-12-25T08:00:00Z", mileage: 1300, energy: "carburant", level: 50, reason: "Choc", keys: 2, damages: [] };
  const signer = (name: string) => ({ name, consent: true, image: `data:image/png;base64,${"A".repeat(400)}` });
  const rev = async (id: string) => ok(await by.accueil.from("inspections").select("revision").eq("id", id).single()).revision as number;
  async function edl(c: string, kind: "reception" | "restitution", patch: object = {}) {
    const id = ok(await by.accueil.rpc("start_inspection", { p_case: c, p_kind: kind })) as string;
    ok(await by.accueil.rpc("save_inspection", { p_id: id, p_revision: await rev(id), p_data: { ...full, ...patch } }));
    return by.accueil.rpc("sign_inspection", { p_id: id, p_revision: await rev(id), p_photos: [], p_client: signer("Client Fictif"), p_staff: signer("Accueil Fictif") });
  }
  /** Dossier reçu, réparé, prêt pour le contrôle. */
  async function dossier(insurance?: object) {
    const p = plate();
    const c = ok(await by.accueil.rpc("receive_vehicle", { p_data: { plate: p, vehicle: fullVehicle, customer: person(p), reason: "Choc fictif", mileage: "1200" } })) as string;
    await complete(c);
    const q = ok(await by.administratif.rpc("quote_action", { p_action: "save", p_id: null, p_data: { case_id: c, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines: [{ kind: "T1", label: "Travail", qty: 1, unit_price: 100 }], ...(insurance ? { insurance } : {}) } })) as string;
    ok(await by.administratif.rpc("quote_action", { p_action: "accept", p_id: await finalize(q), p_data: await accord(c) }));
    expect((await edl(c, "reception")).error?.message ?? "").toBe("");
    const t = ok(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: c, p_data: { title: "Réparer", category: "Peinture", assignee_id: ids.technicien } })) as string;
    ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "start" }));
    ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "finish" }));
    return { c, q };
  }
  const check = async (c: string, checks: object[] = [], good = true) => by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: good, p_notes: "", p_files: [], p_rework: { checks: [...checks, ...(await goodChecks())] } as never });
  const row = async (c: string) => ok(await admin().from("cases").select("*").eq("id", c).single());
  const board = async (w: Who) => ok(await by[w].rpc("delivery_board")) as Record<string, unknown>[];
  const of = async (w: Who, c: string) => (await board(w)).find((x) => x["id"] === c);
  const exitChecks = async () => (ok(await by.accueil.from("inspection_checklist").select("id,label,scope").eq("active", true).eq("phase", "sortie")) as { id: string; label: string; scope: string }[]).map((k) => ({ ...k, result: "conforme", note: "" }));
  async function invoice(q: string, pay = 0) {
    const i = ok(await by.administratif.rpc("quote_action", { p_action: "invoice", p_id: q, p_data: {} })) as string;
    if (pay) ok(await by.administratif.rpc("save_invoice_payment", { p_data: { invoice_id: i, amount: pay, method: "Virement", paid_on: "2026-12-25", operation_key: crypto.randomUUID() } }));
    return i;
  }

  beforeAll(async () => {
    ok(await admin().from("company_settings").update({ company_name: "Atelier Fictif", address: "1 rue Fictive", legal_form: "SAS", capital: "1 000 €", siret: "12345678901234", vat_number: "FR00000000000", insurance: "Assureur fictif" }).eq("id", 1).select("id"));
    await Promise.all(
      who.map(async (role: Role & Who) => {
        const email = `${role}-${run}@example.test`;
        const { data, error } = await admin().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: `Fictif ${role}` } });
        if (error) throw error;
        ok(await admin().from("user_roles").insert({ user_id: data.user.id, role }).select());
        by[role] = createClient(URL, ANON, opts);
        ids[role] = data.user.id;
        const signed = await by[role].auth.signInWithPassword({ email, password: PASSWORD });
        if (signed.error) throw signed.error;
      }),
    );
  }, 60_000);

  it("la sortie réutilise le contrôle validé : seuls les points de restitution restent demandés", async () => {
    const { c, q } = await dossier();
    expect(await of("accueil", c)).toMatchObject({ group: "controle", done: 1, tasks: 1, exit: "aucun", entry: true });
    refused(await check(c, [{ label: "Finitions", result: "non_conforme" }]), "non conforme");
    refused(await check(c, [{ label: "Finitions", result: "peut-être" }]), "invalides");
    ok(await check(c, [{ label: "Finitions", result: "conforme", autre: "x" }]));
    expect(ok(await admin().from("quality_checks").select("checks").eq("case_id", c).single()).checks[0]).toEqual({ label: "Finitions", result: "conforme" });
    expect(await of("accueil", c)).toMatchObject({ group: "pret" });
    await invoice(q, 120);
    const sortie = await exitChecks();
    expect(sortie.length).toBeGreaterThan(0);
    refused(await edl(c, "restitution", { decision: "sans_reserve", checks: sortie.slice(1) }), "Complétez tous les points");
    expect((await edl(c, "restitution", { decision: "sans_reserve", checks: sortie })).error?.message ?? "").toBe("");
    const signed = ok(await admin().from("inspections").select("snapshot,content_sha256").eq("case_id", c).eq("kind", "restitution").single());
    expect((signed.snapshot as { quality: object }).quality).toMatchObject({ by: "Fictif chef_atelier", checks: expect.arrayContaining([{ label: "Finitions", result: "conforme" }]) });
    expect(signed.content_sha256).toMatch(/^[0-9a-f]{64}$/);
    // Restitution physique enregistrée ; la clôture reste un acte distinct.
    expect(await row(c)).toMatchObject({ closed_at: null });
    expect((await row(c)).returned_at).not.toBeNull();
    expect(await of("administratif", c)).toMatchObject({ group: "restitue", exit: "signe", unpaid: false });
    for (const w of ["accueil", "chef_atelier", "technicien"] as const) refused(await by[w].rpc("close_case", { p_case: c }), "réservée");
    ok(await by.administratif.rpc("close_case", { p_case: c }));
    expect(await of("administratif", c)).toBeUndefined();
    refused(await by.chef_atelier.rpc("reopen_closed_case", { p_case: c }), "Réservé");
    ok(await by.administratif.rpc("reopen_closed_case", { p_case: c }));
    expect(await of("administratif", c)).toMatchObject({ group: "restitue" });
  });

  it("règlement différé : rendu après confirmation, toujours suivi, clôture refusée tant qu’il est dû", async () => {
    const { c, q } = await dossier();
    ok(await check(c));
    refused(await by.administratif.rpc("close_case", { p_case: c }), "pas encore restitué");
    const i = await invoice(q);
    const exit = { decision: "sans_reserve", checks: await exitChecks() };
    refused(await edl(c, "restitution", exit), "Facturation à régulariser");
    ok(await by.administratif.rpc("confirm_billing", { p_case: c, p_reason: "Paiement à trente jours" }));
    expect((await edl(c, "restitution", exit)).error?.message ?? "").toBe("");
    expect(await of("accueil", c)).toMatchObject({ group: "restitue", unpaid: true, customer_due: 120, confirmed: true });
    expect(await of("chef_atelier", c)).toMatchObject({ unpaid: true, customer_due: null, insurance_due: null });
    refused(await by.administratif.rpc("close_case", { p_case: c, p_note: "On abandonne" }), "seul l’administrateur");
    refused(await by.responsable.rpc("close_case", { p_case: c }), "Indiquez pourquoi");
    ok(await by.administratif.rpc("save_invoice_payment", { p_data: { invoice_id: i, amount: 120, method: "Virement", paid_on: "2026-12-25", operation_key: crypto.randomUUID() } }));
    ok(await by.administratif.rpc("close_case", { p_case: c }));
    expect((await row(c)).closed_by).toBe(ids.administratif);
  });

  it("part d’assurance en attente : n’empêche pas la livraison, mais reste suivie", async () => {
    const { c, q } = await dossier({ covered: 90, company: "Assureur fictif" });
    ok(await check(c));
    await invoice(q, 30);
    expect((await edl(c, "restitution", { decision: "sans_reserve", checks: await exitChecks() })).error?.message ?? "").toBe("");
    expect(await of("administratif", c)).toMatchObject({ unpaid: false, insured: true, insurance_pending: true, insurance_due: 90 });
    refused(await by.administratif.rpc("close_case", { p_case: c }), "somme à régulariser");
    ok(await by.responsable.rpc("close_case", { p_case: c, p_note: "Solde assurance abandonné" }));
  });

  it("suivi réservé à l’encadrement et à l’accueil", async () => {
    refused(await by.technicien.rpc("delivery_board"), "Réservé");
    expect((await createClient(URL, ANON, opts).rpc("delivery_board")).error).not.toBeNull();
    expect((await by.administratif.from("cases").update({ closed_at: new Date().toISOString() }).neq("plate", "").select("id")).data ?? []).toHaveLength(0);
  });

  it("checklist : le moment du contrôle est conservé quand il n’est pas précisé", async () => {
    const list = ok(await by.accueil.from("inspection_checklist").select("id,label,scope,phase").eq("active", true).order("position"));
    refused(await by.chef_atelier.rpc("save_inspection_checklist", { p_items: list }), "Réservé");
    ok(await by.responsable.rpc("save_inspection_checklist", { p_items: list.map(({ id, label, scope }) => ({ id, label, scope })) }));
    expect(ok(await by.accueil.from("inspection_checklist").select("id,label,scope,phase").eq("active", true).order("position"))).toEqual(list);
  });
});
