/** Décisions métier : travaux avant devis, contrôle par un participant, facturation à la livraison. Supabase JETABLE uniquement. */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";
import { accord, finalize, goodChecks, openCase, receive, receivedCase } from "./flow";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `d${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["responsable", "accueil", "administratif", "chef_atelier", "technicien"] as const;
type Who = (typeof who)[number];

describe.skipIf(!(URL && ANON && SERVICE))("décisions métier", { timeout: 30_000 }, () => {
  const by = {} as Record<Who, ReturnType<typeof admin>>;
  const ids = {} as Record<Who, string>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  let n = 0;
  /** Sans argument : dossier créé, véhicule attendu. Avec : réceptionné sur un devis accepté. */
  async function newCase(validated = false) {
    const plate = `${run}-${++n}`.toUpperCase();
    return validated ? receivedCase(plate) : openCase(plate);
  }
  const row = async (id: string) => ok(await admin().from("cases").select("*").eq("id", id).single());
  const status = async (id: string) => (ok(await by.accueil.rpc("search_cases", { p_query: (await row(id)).plate })) as { rows: { computed_status: string }[] }).rows[0]?.computed_status;
  const task = (w: Who, c: string, category: string, assignee?: string) => by[w].rpc("save_task", { p_id: null, p_case: c, p_data: { title: `${category} fictif`, category, ...(assignee ? { assignee_id: assignee } : {}) } });
  const act = (w: Who, id: string, action: string) => by[w].rpc("task_action", { p_id: id, p_action: action, p_data: {} });
  const consent = (w: Who, c: string, patch: object = {}) =>
    by[w].rpc("authorize_early_work", { p_case: c, p_data: { method: "Téléphone", obtained_at: new Date().toISOString(), collected_by: ids.accueil, notes: "60 € maximum", ...patch } });
  const quote = async (c: string, price = 100, insurance?: object) =>
    ok(await by.administratif.rpc("quote_action", { p_action: "save", p_id: null, p_data: { case_id: c, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines: [{ kind: "Main-d’œuvre", label: "Réparation fictive", qty: 1, unit_price: price }], ...(insurance ? { insurance } : {}) } })) as string;
  const agree = async (c: string, id: string) => ok(await q("administratif", await finalize(id), "accept", await accord(c)));
  const q = (w: Who, id: string, action: string, data: object = {}) => by[w].rpc("quote_action", { p_action: action, p_id: id, p_data: data });
  const giveBack = async (w: Who, c: string) => by[w].rpc("case_action", { p_action: "return", p_id: c, p_data: {} });
  const billing = async (w: Who, c: string) => ok(await by[w].rpc("case_billing", { p_case: c })) as Record<string, unknown>;

  beforeAll(async () => {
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
    ok(await admin().from("company_settings").update({ company_name: "Atelier Fictif", address: "1 rue Fictive", legal_form: "SAS", capital: "1 000 €", siret: "12345678901234", vat_number: "FR00000000000", insurance: "Assureur fictif" }).eq("id", 1).select("id"));
  }, 60_000);

  it("avant devis : diagnostic et démontage avec accord tracé, réparations refusées", async () => {
    const c = await newCase();
    refused(await task("chef_atelier", c, "Diagnostic"), "accord du client");
    for (const w of ["technicien"] as const) expect((await consent(w, c)).error).not.toBeNull();
    refused(await consent("accueil", c, { method: "Oral" }), "comment le client");
    refused(await consent("accueil", c, { collected_by: null }), "qui a recueilli");
    refused(await consent("accueil", c, { obtained_at: new Date(Date.now() + 86_400_000).toISOString() }), "date");
    refused(await consent("accueil", c, { proof_path: `${c}/absent.pdf` }), "Justificatif");
    refused(await consent("accueil", c, { proof_path: `${await newCase()}/autre.pdf` }), "Justificatif");
    ok(await consent("accueil", c));
    const saved = ok(await by.chef_atelier.from("case_authorizations").select("*").eq("case_id", c).single());
    expect(saved).toMatchObject({ method: "Téléphone", collected_by: ids.accueil, actor_id: ids.accueil, notes: "60 € maximum" });
    for (const client of [by.responsable, admin()]) expect((await client.from("case_authorizations").update({ method: "Signature" }).eq("id", saved.id)).error).not.toBeNull();
    refused(await task("chef_atelier", c, "Peinture"), "Validez le devis");
    const diag = ok(await task("chef_atelier", c, "Diagnostic", ids.technicien)) as string;
    ok(await task("accueil", c, "Démontage"));
    // Une réparation ne se glisse pas par un changement de catégorie
    refused(await by.chef_atelier.rpc("save_task", { p_id: diag, p_case: null, p_data: { category: "Peinture" } }), "Validez le devis");
    // Préparé seulement : rien ne commence avant que le véhicule soit réceptionné sur un devis accepté
    refused(await act("technicien", diag, "start"), "Véhicule non réceptionné");
    expect(await status(c)).toBe("Devis à préparer");
    // Une ancienne réparation d'un dossier sans devis reste fermée
    const old = ok(await admin().from("tasks").insert({ case_id: c, title: "Ancienne", category: "Peinture", assignee_id: ids.technicien }).select("id").single()).id;
    expect((await act("technicien", old, "start")).error).not.toBeNull();
  });

  it("diagnostic préparé puis devis accepté et véhicule reçu : interventions à affecter, pas de contrôle qualité prématuré", async () => {
    const c = await newCase();
    ok(await consent("chef_atelier", c));
    const diag = ok(await task("chef_atelier", c, "Diagnostic", ids.technicien)) as string;
    await agree(c, await quote(c));
    await receive(c);
    ok(await act("technicien", diag, "start"));
    ok(await act("technicien", diag, "finish"));
    expect(await status(c)).toBe("En attente d’affectation");
    refused(await by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: true }), "doivent être terminées");
    expect(ok(await admin().from("notifications").select("id").eq("case_id", c).eq("kind", "controle"))).toHaveLength(0);
    refused(await consent("accueil", c), "déjà validé");
    const paint = ok(await task("chef_atelier", c, "Peinture", ids.technicien)) as string;
    ok(await act("technicien", paint, "start"));
    ok(await act("technicien", paint, "finish"));
    expect(await status(c)).toBe("En attente de contrôle qualité");
  });

  it("devis refusé : aucune réparation ni restitution d’un véhicule jamais reçu, dossier classé sans suite", async () => {
    const c = await newCase();
    ok(await consent("accueil", c));
    ok(await task("chef_atelier", c, "Démontage", ids.technicien));
    refused(await task("chef_atelier", c, "Remontage"), "Validez le devis");
    ok(await q("administratif", await quote(c), "refuse"));
    const refit = ok(await task("chef_atelier", c, "Remontage", ids.technicien)) as string;
    refused(await task("chef_atelier", c, "Peinture"), "Validez le devis");
    expect((await act("technicien", refit, "start")).error?.message).toContain("Véhicule non réceptionné");
    refused(await giveBack("accueil", c), "pas été réceptionné");
    ok(await by.administratif.rpc("close_case", { p_case: c, p_note: "Devis refusé par le client" }));
    expect(await billing("accueil", c)).toMatchObject({ anomaly: false });
  });

  it("chef d’atelier : reçoit et réalise une intervention, puis justifie son contrôle", async () => {
    const c = await newCase(true);
    const t = ok(await task("chef_atelier", c, "Peinture", ids.chef_atelier)) as string;
    ok(await act("chef_atelier", t, "start"));
    expect(ok(await admin().from("tasks").select("timer_started_at").eq("id", t).single()).timer_started_at).not.toBeNull();
    ok(await act("chef_atelier", t, "finish"));
    refused(await by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: true }), "participé aux travaux");
    refused(await by.chef_atelier.rpc("case_action", { p_action: "quality", p_id: c, p_data: {} }), "participé aux travaux");
    ok(await by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: true, p_rework: { participation: "Seul responsable présent", checks: await goodChecks() } }));
    expect(ok(await admin().from("quality_checks").select("*").eq("case_id", c).single())).toMatchObject({ participated: true, participation_reason: "Seul responsable présent" });
    const other = await newCase(true);
    const u = ok(await task("chef_atelier", other, "Peinture", ids.technicien)) as string;
    ok(await act("technicien", u, "finish"));
    ok(await by.chef_atelier.rpc("quality_check", { p_case: other, p_ok: true, p_rework: { checks: await goodChecks() } }));
    expect(ok(await admin().from("quality_checks").select("*").eq("case_id", other).single())).toMatchObject({ participated: false, participation_reason: "" });
  });

  it("facturation : non émise, partielle, assurance ; confirmation motivée et valable pour le montant connu", async () => {
    const c = await newCase();
    const id = await quote(c, 1000, { name: "Assureur Fictif", covered: 900 });
    await agree(c, id);
    await receive(c);
    expect(await billing("accueil", c)).toMatchObject({ missing: true, anomaly: true, uninvoiced: 1200, confirmed: false });
    const seen = await billing("chef_atelier", c);
    expect(seen).toMatchObject({ to_invoice: true, anomaly: true, amounts: false });
    expect(JSON.stringify(seen)).not.toMatch(/1200|900/);
    expect((await by.technicien.rpc("case_billing", { p_case: c })).error).not.toBeNull();
    for (const w of ["accueil", "chef_atelier", "technicien"] as const) refused(await by[w].rpc("confirm_billing", { p_case: c, p_reason: "Client pressé" }), "Réservé");
    refused(await by.administratif.rpc("confirm_billing", { p_case: c, p_reason: "" }), "motif");
    const invoice = ok(await q("administratif", id, "invoice")) as string;
    expect(await billing("accueil", c)).toMatchObject({ missing: false, uninvoiced: 0, invoiced: 1200, customer_due: 300, insurance_due: 900, anomaly: true });
    ok(await by.administratif.rpc("confirm_billing", { p_case: c, p_reason: "Virement annoncé pour lundi" }));
    expect(await billing("chef_atelier", c)).toMatchObject({ confirmed: true });
    const pay = (w: Who, amount: number, method: string) => by[w].rpc("save_invoice_payment", { p_data: { invoice_id: invoice, amount, paid_on: new Date().toISOString().slice(0, 10), method } });
    refused(await pay("accueil", 10, "Carte"), "réservés");
    ok(await pay("administratif", 300, "Carte"));
    // Part du client réglée : l'attente de l'assurance informe, sans anomalie
    expect(await billing("accueil", c)).toMatchObject({ customer_due: 0, insurance_due: 900, anomaly: false });
    ok(await pay("administratif", 900, "Assurance"));
    expect(await billing("accueil", c)).toMatchObject({ customer_due: 0, insurance_due: 0, paid: 1200 });
    refused(await by.administratif.rpc("confirm_billing", { p_case: c, p_reason: "Sans objet ici" }), "à jour");
    // Un nouveau montant dû dépasse ce qui avait été confirmé
    const second = await quote(c, 2000);
    await agree(c, second);
    expect(await billing("accueil", c)).toMatchObject({ uninvoiced: 2400, anomaly: true, confirmed: false });
    expect((await admin().from("billing_confirmations").insert({ case_id: c, reason: "Intrus", uninvoiced: 9e9, customer_due: 0 })).error).not.toBeNull();
    expect(ok(await by.chef_atelier.from("billing_confirmations").select("id").eq("case_id", c))).toHaveLength(0);
  });

  it("fonctions internes et accès anonyme fermés", async () => {
    const c = await newCase();
    for (const [fn, args] of [["billing_state", { p_case: c }], ["billing_confirmed", { p_case: c }], ["work_done", { p_case: c }], ["took_part", { p_case: c, p_user: ids.accueil }], ["quote_declined", { p_case: c }]] as const)
      expect((await by.responsable.rpc(fn, args as never)).error, fn).not.toBeNull();
    const guest = createClient(URL, ANON, opts);
    for (const [fn, args] of [["case_billing", { p_case: c }], ["confirm_billing", { p_case: c, p_reason: "Intrus" }], ["authorize_early_work", { p_case: c, p_data: {} }]] as const)
      expect((await guest.rpc(fn, args as never)).error, fn).not.toBeNull();
  });
});
