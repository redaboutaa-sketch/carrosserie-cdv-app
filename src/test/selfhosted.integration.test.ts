/**
 * Tests d'intégration contre un Supabase self-hosted JETABLE (jamais la production).
 * Ignorés sauf si SUPABASE_IT_URL, SUPABASE_IT_ANON_KEY et SUPABASE_IT_SERVICE_KEY sont définis.
 * Lancement : /opt/carrosserie-cdv-app/db/integration-test.sh (crée puis détruit une instance isolée).
 * Toutes les données sont fictives (domaine example.test).
 */
import { accord, finalize, fullCase, fullCustomer, fullVehicle } from "./flow";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const enabled = !!(URL && ANON && SERVICE);

type Client = SupabaseClient;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = Date.now().toString(36);

async function user(admin: Client, label: string, role?: "accueil" | "technicien" | "responsable") {
  const email = `${label}-${run}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: `Fictif ${label}` },
  });
  if (error) throw error;
  const id = data.user.id;
  if (role) {
    const { error: roleError } = await admin.from("user_roles").insert({ user_id: id, role });
    if (roleError) throw roleError;
  }
  const client = createClient(URL, ANON, opts);
  const { error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id, client };
}

describe.skipIf(!enabled)("Supabase self-hosted : sécurité et règles métier", { timeout: 30_000 }, () => {
  let admin: Client;
  let anon: Client;
  let responsable: Awaited<ReturnType<typeof user>>;
  let accueil: Awaited<ReturnType<typeof user>>;
  let technicien: Awaited<ReturnType<typeof user>>;
  let autreTechnicien: Awaited<ReturnType<typeof user>>;
  let nouveau: Awaited<ReturnType<typeof user>>;
  let caseId = "";
  let otherCaseId = "";

  beforeAll(async () => {
    admin = createClient(URL, SERVICE, opts);
    anon = createClient(URL, ANON, opts);
    responsable = await user(admin, "responsable", "responsable");
    accueil = await user(admin, "accueil", "accueil");
    technicien = await user(admin, "tech", "technicien");
    autreTechnicien = await user(admin, "tech2", "technicien");
    nouveau = await user(admin, "nouveau");
    const { error: companyError } = await admin.from("company_settings").upsert({
      id: 1,
      company_name: "Carrosserie Fictive",
      address: "1 rue de l’Essai, 59000 Lille",
      legal_form: "SARL",
      capital: "1 000 €",
      siret: "00000000000000",
      vat_number: "FR00000000000",
      insurance: "Assurance fictive",
    });
    if (companyError) throw companyError;
    // Un devis se finalise sur un dossier relié à une fiche véhicule.
    const customer = await admin.from("customers").insert(fullCustomer).select("id").single();
    if (customer.error) throw customer.error;
    const vehicle = await admin.from("vehicles").insert({ ...fullVehicle, customer_id: customer.data.id, plate: "ZZ-001-ZZ", model: "Fictive" }).select("id").single();
    if (vehicle.error) throw vehicle.error;
    const cases = await admin
      .from("cases")
      .insert([
        { vehicle_id: vehicle.data.id, plate: "ZZ-001-ZZ", brand: "Marque", model: "Fictive", client_name: "Client Fictif", ...fullCase },
        { plate: "ZZ-002-ZZ", brand: "Marque", model: "Autre", client_name: "Autre Fictif", ...fullCase },
      ])
      .select("id");
    if (cases.error) throw cases.error;
    caseId = cases.data[0]!.id;
    otherCaseId = cases.data[1]!.id;
    const task = await admin
      .from("tasks")
      .insert({ case_id: caseId, title: "Débosselage fictif", category: "Carrosserie", assignee_id: technicien.id });
    if (task.error) throw task.error;
  }, 60_000);

  it("un nouvel inscrit reçoit un profil mais aucun rôle métier", async () => {
    const roles = await admin.from("user_roles").select("role").eq("user_id", nouveau.id);
    expect(roles.data).toEqual([]);
    const profile = await nouveau.client.from("profiles").select("id").eq("id", nouveau.id);
    expect(profile.data).toHaveLength(1);
    expect((await nouveau.client.rpc("is_staff")).data).toBe(false);
    expect((await nouveau.client.from("cases").select("id")).data).toEqual([]);
    expect((await nouveau.client.rpc("quote_action", { p_action: "save", p_id: null as never, p_data: {} })).error).not.toBeNull();
  });

  it("un utilisateur ne peut pas s’attribuer un rôle", async () => {
    const insert = await nouveau.client.from("user_roles").insert({ user_id: nouveau.id, role: "responsable" });
    expect(insert.error).not.toBeNull();
    const rpc = await nouveau.client.rpc("set_staff_role", { p_user: nouveau.id, p_role: "responsable" });
    expect(rpc.error).not.toBeNull();
  });

  it("l’anonyme n’accède à aucune donnée ni fonction", async () => {
    expect((await anon.from("cases").select("id")).data ?? []).toEqual([]);
    expect((await anon.from("invoices").select("id")).data ?? []).toEqual([]);
    expect((await anon.rpc("is_office")).error).not.toBeNull();
  });

  it("les inscriptions publiques et anonymes sont fermées, même par appel direct de l’API", async () => {
    const signup = await anon.auth.signUp({ email: `intrus-${run}@example.test`, password: PASSWORD });
    expect(signup.error?.code).toBe("signup_disabled");
    expect((await anon.auth.signInAnonymously()).error).not.toBeNull();
    // Un lien magique ne crée pas non plus de compte.
    expect((await anon.auth.signInWithOtp({ email: `intrus2-${run}@example.test` })).error).not.toBeNull();
  });

  it("l’anonyme ne peut ni écrire ni déposer de fichier", async () => {
    expect((await anon.from("customers").insert({ name: "Intrus" } as never)).error).not.toBeNull();
    expect((await anon.from("cases").delete().eq("id", caseId)).error).not.toBeNull();
    expect((await anon.rpc("case_action", { p_action: "create", p_data: {} })).error).not.toBeNull();
    const file = new TextEncoder().encode("%PDF-1.4 fictif");
    for (const bucket of ["dossiers", "archives", "achats"]) {
      expect((await anon.storage.from(bucket).upload(`${caseId}/intrus.pdf`, file)).error, bucket).not.toBeNull();
      expect((await anon.storage.from(bucket).list()).data ?? [], bucket).toEqual([]);
    }
  });

  it("retirer un rôle coupe l’accès aux données immédiatement, sans attendre l’expiration du jeton", async () => {
    const parti = await user(admin, "parti", "accueil");
    expect((await parti.client.from("cases").select("id")).data?.length).toBeGreaterThan(0);
    await admin.from("user_roles").delete().eq("user_id", parti.id);
    expect((await parti.client.from("cases").select("id")).data).toEqual([]);
    expect((await parti.client.rpc("search_cases", { p_query: "" } as never)).error).not.toBeNull();
  });

  it("le technicien ne voit que les dossiers où une tâche lui est assignée", async () => {
    const own = await technicien.client.from("cases").select("id");
    expect(own.data?.map((c) => c.id)).toEqual([caseId]);
    const other = await autreTechnicien.client.from("cases").select("id");
    expect(other.data).toEqual([]);
    const office = await accueil.client.from("cases").select("id").in("id", [caseId, otherCaseId]);
    expect(office.data).toHaveLength(2);
  });

  it("devis → accord → facture : numérotation chronologique, facture immuable", async () => {
    const line = { kind: "Main-d’œuvre", label: "Réparation fictive", qty: 2, unit_price: 50 };
    const denied = await technicien.client.rpc("quote_action", {
      p_action: "save",
      p_id: null as never,
      p_data: { case_id: caseId, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", lines: [line] },
    });
    expect(denied.error?.message).toContain("réservés au service administratif");
    // L’accueil consulte les devis sans les modifier.
    expect((await accueil.client.rpc("quote_action", { p_action: "save", p_id: null as never, p_data: {} })).error?.message).toContain("réservés");

    const numbers: string[] = [];
    for (let i = 0; i < 2; i++) {
      const quote = await responsable.client.rpc("quote_action", {
        p_action: "save",
        p_id: null as never,
        p_data: { case_id: caseId, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", lines: [line], vat_rate: 20 },
      });
      expect(quote.error).toBeNull();
      const quoteId = quote.data as unknown as string;
      expect((await responsable.client.rpc("quote_action", { p_action: "accept", p_id: await finalize(quoteId), p_data: await accord(caseId) })).error).toBeNull();
      const invoice = await responsable.client.rpc("quote_action", { p_action: "invoice", p_id: quoteId, p_data: {} });
      expect(invoice.error, JSON.stringify(invoice.error)).toBeNull();
      expect(invoice.data, "facture créée").toBeTruthy();
      const again = await responsable.client.rpc("quote_action", { p_action: "invoice", p_id: quoteId, p_data: {} });
      expect(again.data).toBe(invoice.data);
      const row = await responsable.client.from("invoices").select("number").eq("id", invoice.data as unknown as string).single();
      expect(row.error, JSON.stringify(row.error)).toBeNull();
      numbers.push(row.data!.number);
    }
    const seq = numbers.map((n) => Number(n.split("-").pop()));
    expect(numbers[0]).toMatch(/^F-\d{4}-\d{4}$/);
    expect(seq[1]).toBe(seq[0]! + 1);
    // Le harnais positionne invoice_seq comme après une migration (setval) : la numérotation doit reprendre à la suite.
    const start = Number(process.env["SUPABASE_IT_INVOICE_SEQ_START"] ?? NaN);
    if (Number.isFinite(start)) expect(seq[0]).toBe(start + 1);

    const invoices = await admin.from("invoices").select("id").eq("number", numbers[0]!);
    const id = invoices.data![0]!.id;
    const update = await admin.from("invoices").update({ customer_name: "Modifié" }).eq("id", id);
    expect(update.error?.message).toContain("ne peut être ni modifiée ni supprimée");
    const remove = await admin.from("invoices").delete().eq("id", id);
    expect(remove.error?.message).toContain("ne peut être ni modifiée ni supprimée");
    const direct = await responsable.client.from("invoices").insert({
      quote_id: id,
      case_id: caseId,
      customer_name: "x",
      lines: [],
      vat_rate: 20,
    });
    expect(direct.error).not.toBeNull();
  });

  it("documents privés : accès selon le dossier, archives non remplaçables", async () => {
    // Uint8Array plutôt que Blob : le Blob de jsdom n'est pas sérialisable par le fetch natif de Node.
    const pdf = new TextEncoder().encode("%PDF-1.4 fictif");
    const path = `${caseId}/fictif-${run}.pdf`;
    expect((await accueil.client.storage.from("dossiers").upload(path, pdf, { contentType: "application/pdf" })).error).toBeNull();
    expect((await technicien.client.storage.from("dossiers").download(path)).error).toBeNull();
    expect((await autreTechnicien.client.storage.from("dossiers").download(path)).error).not.toBeNull();
    expect((await anon.storage.from("dossiers").download(path)).error).not.toBeNull();
    expect((await nouveau.client.storage.from("dossiers").createSignedUrl(path, 60)).error).not.toBeNull();
    const signed = await accueil.client.storage.from("dossiers").createSignedUrl(path, 60);
    expect(signed.data?.signedUrl).toContain("/storage/v1/object/sign/dossiers/");

    const archive = `F-${run}/original.pdf`;
    expect((await accueil.client.storage.from("archives").upload(archive, pdf, { contentType: "application/pdf" })).error).not.toBeNull();
    expect((await responsable.client.storage.from("archives").upload(archive, pdf, { contentType: "application/pdf" })).error).toBeNull();
    expect((await technicien.client.storage.from("archives").download(archive)).error).not.toBeNull();
    expect((await responsable.client.storage.from("archives").upload(archive, pdf, { upsert: true, contentType: "application/pdf" })).error).not.toBeNull();
    await responsable.client.storage.from("archives").remove([archive]);
    expect((await accueil.client.storage.from("archives").download(archive)).error).toBeNull();

    expect((await technicien.client.storage.from("achats").upload(`x-${run}.pdf`, pdf, { contentType: "application/pdf" })).error).not.toBeNull();
    expect((await accueil.client.storage.from("achats").upload(`x-${run}.pdf`, pdf, { contentType: "application/pdf" })).error).toBeNull();
  });

});
