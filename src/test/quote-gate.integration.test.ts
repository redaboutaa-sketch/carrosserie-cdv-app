/** Devis accepté obligatoire avant la réception : écran, API, rôle de service, concurrence. Supabase JETABLE uniquement. */
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";
import { acceptedQuote, accord, complete, draftReception, finalize, fullCase, fullVehicle, goodChecks, openCase, person, receive, receivedCase, saveQuote, signReception } from "./flow";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `g${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["super_admin", "accueil", "administratif", "chef_atelier", "technicien"] as const;
type Who = (typeof who)[number];
const IMPOSSIBLE = "La réception du véhicule est impossible tant que le devis n’a pas été accepté par le client.";

describe.skipIf(!(URL && ANON && SERVICE))("devis accepté avant réception", { timeout: 40_000 }, () => {
  const by = {} as Record<Who, ReturnType<typeof admin>>;
  const ids = {} as Record<Who, string>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  let n = 0;
  const plate = () => `${run}-${++n}`.toUpperCase();
  const row = async (id: string) => ok(await admin().from("cases").select("*").eq("id", id).single());
  const quoteRow = async (id: string) => ok(await admin().from("quotes").select("*").eq("id", id).single());
  const act = (action: string, id: string | null, data: object = {}, w: Who = "administratif") => by[w].rpc("quote_action", { p_action: action, p_id: id, p_data: data });
  const start = (c: string, w: Who = "accueil") => by[w].rpc("start_inspection", { p_case: c, p_kind: "reception" });
  const status = async (c: string) => (ok(await by.accueil.rpc("search_cases", { p_query: (await row(c)).plate })) as { rows: { computed_status: string }[] }).rows[0]?.computed_status;
  const present = async () => (ok(await by.accueil.rpc("search_cases", {})) as { counts: { active: number } }).counts.active;
  const events = async (c: string) => ok(await admin().from("events").select("title,actor_id").eq("case_id", c)) as { title: string; actor_id: string | null }[];
  const notices = async (c: string) => ok(await admin().from("notifications").select("title").eq("case_id", c)).map((x) => x.title as string);
  const visit = (c: string, kind: string, confirm = false, w: Who = "accueil") => by[w].rpc("plan_visit", { p_case: c, p_kind: kind, p_at: new Date(Date.now() + 86_400_000).toISOString(), p_confirm: confirm });
  const task = async (c: string, extra: object = {}) => ok(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: c, p_data: { title: "Peindre", category: "Peinture", assignee_id: ids.technicien, ...extra } })) as string;
  const work = (t: string, action = "start") => by.technicien.rpc("task_action", { p_id: t, p_action: action, p_data: {} });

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
  }, 60_000);

  // Un technicien n’a qu’un chronomètre : chaque essai rend le sien.
  afterEach(async () => {
    for (const t of ok(await admin().from("tasks").select("id").eq("assignee_id", ids.technicien).not("timer_started_at", "is", null))) ok(await work(t.id, "pause"));
  });

  it("enregistrement du véhicule et création du devis permis sans réception ; le véhicule n’est pas compté à l’atelier", async () => {
    const before = await present();
    const p = plate();
    const c = ok(await by.accueil.rpc("receive_vehicle", { p_data: { plate: p, vehicle: fullVehicle, customer: person(p), reason: "Choc fictif", mileage: "1200" } })) as string;
    await complete(c);
    expect(await row(c)).toMatchObject({ reception_origin: "", received_at: null });
    expect(await status(c)).toBe("Devis à préparer");
    ok(await visit(c, "estimation"));
    await saveQuote(c, undefined, {}, by.administratif);
    expect(await status(c)).toBe("Devis en préparation");
    expect(await present()).toBe(before);
    expect((await events(c)).map((e) => e.title).join()).toContain("Dossier créé · véhicule attendu");
  });

  it("réception refusée : aucun devis, brouillon, envoyé, refusé, expiré, annulé ; même par le super administrateur", async () => {
    const states: Record<string, (c: string) => Promise<unknown>> = {
      aucun: async () => undefined,
      brouillon: (c) => saveQuote(c),
      finalise: async (c) => finalize(await saveQuote(c)),
      envoye: async (c) => ok(await admin().from("quotes").update({ status: "Envoyé" }).eq("id", await finalize(await saveQuote(c))).select("id")),
      refuse: async (c) => ok(await act("refuse", await saveQuote(c))),
      annule: async (c) => ok(await act("cancel", await acceptedQuote(c), { reason: "Client indécis" })),
      expire: async (c) => ok(await admin().from("quotes").insert({ case_id: c, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", status: "Envoyé", lines: [], created_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }).select("id")),
    };
    for (const [state, prepare] of Object.entries(states)) {
      const c = await openCase(plate());
      await prepare(c);
      for (const w of ["accueil", "chef_atelier", "super_admin"] as const) refused(await start(c, w), IMPOSSIBLE);
      expect(ok(await by.accueil.rpc("reception_gate", { p_case: c })), state).toMatchObject({ allowed: false, code: `devis_${state}` });
      refused(await visit(c, "reception", true), IMPOSSIBLE);
      expect(await row(c), state).toMatchObject({ reception_origin: "", received_at: null });
      expect(ok(await by.accueil.from("cases").select("quote_state").eq("id", c).single())).toEqual({ quote_state: state });
    }
  });

  it("devis accepté valide : réception enregistrée avec sa date, son responsable, son devis et sa fiche", async () => {
    const before = await present();
    const c = await openCase(plate());
    const q = await acceptedQuote(c);
    expect(await status(c)).toBe("Réception à planifier");
    expect(await present()).toBe(before);
    ok(await visit(c, "reception", true));
    expect(await status(c)).toBe("Réception planifiée");
    const sheet = await draftReception(c, by.accueil);
    expect(await row(c)).toMatchObject({ reception_origin: "" });
    ok(await signReception(sheet, by.accueil));
    const now = await row(c);
    expect(now).toMatchObject({ reception_origin: "devis", received_by: ids.accueil, reception_quote_id: q, reception_inspection_id: sheet });
    expect(now.received_at).not.toBeNull();
    expect(await status(c)).toBe("En attente d’affectation");
    expect(await present()).toBe(before + 1);
    const number = (await quoteRow(q)).number;
    expect(await events(c)).toContainEqual({ title: `Véhicule réceptionné · devis ${number} accepté`, actor_id: ids.accueil });
    // Double réception
    expect(ok(await by.accueil.rpc("reception_gate", { p_case: c }))).toMatchObject({ allowed: false, code: "deja_recu" });
    expect((await signReception(sheet, by.accueil)).error).not.toBeNull();
    refused(await admin().from("cases").update({ received_at: new Date().toISOString() }).eq("id", c), "déjà réceptionné");
  });

  it("fiche d’entrée incomplète : véhicule non réceptionné", async () => {
    const c = await openCase(plate());
    await acceptedQuote(c);
    const id = ok(await start(c)) as string;
    expect((await signReception(id, by.accueil)).error).not.toBeNull();
    expect((await row(c)).reception_origin).toBe("");
  });

  it("devis d’un autre véhicule ou d’une réparation précédente : sans effet sur ce dossier", async () => {
    const other = await openCase(plate());
    const foreign = await acceptedQuote(other);
    const p = plate();
    const old = await receivedCase(p);
    const vehicle = (await row(old)).vehicle_id;
    const next = ok(await admin().from("cases").insert({ ...fullCase, vehicle_id: vehicle, plate: p, brand: "Marque", model: "Test", client_name: "Client Fictif" }).select("id").single()).id as string;
    refused(await start(next), IMPOSSIBLE);
    const sheet = ok(await admin().from("inspections").select("id").eq("case_id", old).single()).id;
    for (const quote of [foreign, (await row(old)).reception_quote_id])
      refused(await admin().from("cases").update({ reception_origin: "devis", received_at: new Date().toISOString(), received_by: ids.accueil, reception_quote_id: quote, reception_inspection_id: sheet }).eq("id", next), IMPOSSIBLE);
    // Un devis ne se déplace pas d’un dossier à l’autre
    refused(await admin().from("quotes").update({ case_id: next }).eq("id", foreign), "identité");
    // Le véhicule du dossier doit être celui de la fiche
    const wrong = ok(await admin().from("cases").insert({ ...fullCase, vehicle_id: vehicle, plate: plate(), brand: "Marque", model: "Test", client_name: "Client Fictif" }).select("id").single()).id as string;
    await expect(acceptedQuote(wrong)).rejects.toThrow("fiche véhicule");
    refused(await start(wrong), "ne correspond");
  });

  it("accord traçable : justificatif, mode écrit, montant et version ; ni envoi ni consultation ne valent accord", async () => {
    const c = await openCase(plate()), elsewhere = await openCase(plate());
    const q = await saveQuote(c);
    // Un brouillon ne s’accepte pas et ne s’envoie pas, même par appel direct.
    refused(await act("accept", q, await accord(c)), "Finalisez le devis");
    refused(await by.administratif.rpc("claim_quote_send", { p_quote: q }), "Finalisez le devis");
    for (const status of ["Envoyé", "Accepté"]) refused(await admin().from("quotes").update({ status }).eq("id", q), "finalisez-le");
    await finalize(q);
    refused(await act("save", q, { case_id: c, customer_name: "Autre", vat_rate: 20, lines: [{ kind: "Autre", label: "x", qty: 1, unit_price: 1 }] }), "");
    for (const patch of [{ customer_email: "autre@example.test" }, { customer_address: "ailleurs" }, { lines: [] }]) refused(await admin().from("quotes").update(patch).eq("id", q), "brouillon");
    refused(await admin().from("quotes").update({ final_sha256: "b".repeat(64) }).eq("id", q), "ne se remplace pas");
    refused(await act("accept", q, { method: "Signature", name: "Client Fictif" }), "justificatif");
    refused(await act("accept", q, await accord(c, { method: "Téléphone" })), "écrit ou signé");
    refused(await act("accept", q, await accord(elsewhere)), "introuvable");
    refused(await act("accept", q, await accord(c, { accepted_at: new Date(Date.now() + 86_400_000).toISOString() })), "futur");
    for (const w of ["accueil", "chef_atelier", "technicien"] as const) refused(await act("accept", q, await accord(c), w), "réservés");
    refused(await by.super_admin.rpc("case_action", { p_action: "quote", p_id: c, p_data: { reference: "EXT-1", method: "Signature" } }), "");
    expect((await row(c)).quote_validated_at).toBeNull();
    refused(await admin().from("quotes").update({ status: "Accepté" }).eq("id", q), "Accord incomplet");
    ok(await act("accept", q, await accord(c, { name: "Camille Fictive" })));
    expect(await quoteRow(q)).toMatchObject({ status: "Accepté", version: 1, accepted_name: "Camille Fictive", accepted_method: "Signature", accepted_by: ids.administratif, accepted_amount: 120 });
    refused(await admin().from("quotes").update({ accepted_amount: 1 }).eq("id", q), "ne se modifie pas");
    refused(await admin().from("quotes").update({ lines: [] }).eq("id", q), "brouillon");
    expect((await notices(c)).filter((t) => t.includes("réception à planifier"))).toHaveLength(1);
  });

  it("finalisation : contrôles bloquants, droits, relecture périmée et une seule finalisation", async () => {
    const c = await openCase(plate());
    const review = async (id: string, w: keyof typeof by = "administratif") => by[w].rpc("quote_finalization", { p_quote: id });
    const codes = async (id: string, level: string) => (ok(await review(id)) as { issues: { code: string; level: string }[] }).issues.filter((i) => i.level === level).map((i) => i.code);
    const free = await saveQuote(c, [{ kind: "Autre", label: "Gratuit", qty: 1, unit_price: 0 }]);
    expect(await codes(free, "bloquant")).toEqual(["montants"]);
    expect(await codes(free, "avertissement")).toEqual(["email", "prix", "main_oeuvre", "pieces"]);
    await expect(finalize(free)).rejects.toThrow("Impossible de finaliser le devis");
    const orphan = ok(await admin().from("cases").insert({ plate: plate(), brand: "Marque", model: "Test", client_name: "Client Fictif" }).select("id").single()).id as string;
    expect(await codes(await saveQuote(orphan), "bloquant")).toEqual(["vehicule", "dossier.client", "dossier.motif", "dossier.prise_en_charge"]);
    const q = await saveQuote(c);
    for (const w of ["accueil", "chef_atelier", "technicien"] as const) refused(await review(q, w), "réservée");
    const { key } = ok(await review(q)) as { key: string };
    const done = (patch: object = {}) => admin().rpc("quote_finalized", { p_quote: q, p_actor: ids.administratif, p_key: key, p_path: "devis/x/final-x.pdf", p_sha256: "a".repeat(64), p_slot: { page: 1 }, ...patch });
    expect((await by.super_admin.rpc("quote_finalized", { p_quote: q, p_actor: ids.super_admin, p_key: key, p_path: "x", p_sha256: "", p_slot: {} })).error).not.toBeNull();
    refused(await done({ p_actor: ids.technicien }), "réservée");
    refused(await done(), "archivé");
    ok(await admin().from("quotes").update({ customer_address: "2 rue Fictive" }).eq("id", q).select("id"));
    refused(await done(), "a changé");
    await finalize(q);
    await expect(finalize(q)).rejects.toThrow("déjà");
    expect(await quoteRow(q)).toMatchObject({ status: "Finalisé", accepted_at: null });
    const next = ok(await act("revise", q, { reason: "Prix modifiés" })) as string;
    expect(await quoteRow(next)).toMatchObject({ status: "Brouillon", finalized_at: null, final_path: "", final_sha256: "" });
  });

  it("facture : kilométrage repris du dossier, corrigé sur le brouillon, figé à l’émission", async () => {
    const c = await openCase(plate(), { mileage: 0 });
    const q = await acceptedQuote(c);
    const draft = async (action: string, id: string | null, data: object = {}) => by.administratif.rpc("invoice_draft_action", { p_action: action, p_id: id, p_data: data });
    const km = async (table: "invoice_drafts" | "invoices", id: string) => (ok(await admin().from(table).select("mileage").eq("id", id).single()) as { mileage: number | null }).mileage;
    const unknown = ok(await draft("from_quote", q)) as string;
    expect(await km("invoice_drafts", unknown)).toBeNull();
    ok(await draft("delete", unknown));
    await receive(c);
    const d = ok(await draft("from_quote", q)) as string;
    expect(await km("invoice_drafts", d)).toBe(1300);
    const content = { case_id: c, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines: [{ kind: "T1", label: "Travail", qty: 1, unit_price: 100 }] };
    for (const mileage of [0, -5, "abc", 99_999_999]) refused(await draft("save", d, { ...content, mileage }), "Kilométrage invalide");
    ok(await draft("save", d, content));
    expect(await km("invoice_drafts", d)).toBe(1300);
    ok(await draft("save", d, { ...content, mileage: 1350 }));
    const invoice = ok(await draft("issue", d)) as string;
    expect(await km("invoices", invoice)).toBe(1350);
    expect((await admin().from("invoices").update({ mileage: 1 }).eq("id", invoice)).error).not.toBeNull();
    const direct = await openCase(plate(), { mileage: 42_100 });
    expect(await km("invoices", ok(await act("invoice", await acceptedQuote(direct))) as string)).toBe(42_100);
  });

  it("conservation : durées réservées à l’administrateur, mesure de litige unique et tracée, aucune écriture directe", async () => {
    const c = await openCase(plate());
    const save = (w: keyof typeof by, years = 6) => by[w].rpc("save_retention", { p_kind: "autre", p_years: years, p_basis: "Essai", p_validated: false });
    refused(await save("administratif"), "administrateur");
    ok(await save("super_admin").then((r) => ({ ...r, data: true })));
    refused(await save("super_admin", 0), "");
    expect(ok(await by.accueil.from("retention_policies").select("years").eq("kind", "autre").single())).toEqual({ years: 6 });
    expect(ok(await by.technicien.from("retention_policies").select("kind"))).toHaveLength(0);
    const hold = (w: keyof typeof by, reason: string) => by[w].rpc("set_legal_hold", { p_case: c, p_reason: reason });
    refused(await hold("accueil", "Litige"), "administrateur");
    expect((await hold("super_admin", "Litige client")).error).toBeNull();
    expect((await hold("super_admin", "Litige client")).error).not.toBeNull();
    expect((await by.super_admin.from("legal_holds").delete().eq("case_id", c)).error).not.toBeNull();
    expect((await hold("super_admin", "")).error).toBeNull();
    expect((await events(c)).filter((e) => e.title.startsWith("Conservation prolongée"))).toHaveLength(2);
  });

  it("devis fait ailleurs : repris avec montant, référence et justificatif", async () => {
    const c = await openCase(plate());
    refused(await act("external", null, { case_id: c, amount: "850,00", ...(await accord(c)) }), "référence");
    refused(await act("external", null, { case_id: c, reference: "EXT-7", amount: "850,00", method: "Signature", name: "Client Fictif" }), "justificatif");
    expect(ok(await admin().from("quotes").select("id").eq("case_id", c))).toHaveLength(0);
    const q = ok(await act("external", null, { case_id: c, reference: "EXT-7", amount: "850,00", ...(await accord(c)) })) as string;
    expect(await quoteRow(q)).toMatchObject({ external_reference: "EXT-7", accepted_amount: 1020, status: "Accepté" });
    await receive(c);
  });

  it("devis modifié après l’accord : nouvelle version, nouvel accord exigé, rendez-vous bloqué, historique conservé", async () => {
    const c = await openCase(plate());
    const v1 = await acceptedQuote(c);
    ok(await visit(c, "reception", true));
    refused(await act("save", v1, { case_id: c, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines: [{ kind: "Autre", label: "Plus", qty: 1, unit_price: 900 }] }), "");
    const v2 = ok(await act("revise", v1, { reason: "Travaux modifiés" })) as string;
    expect(await quoteRow(v1)).toMatchObject({ status: "Remplacé", accepted_name: "Client Fictif", accepted_amount: 120 });
    expect(await quoteRow(v2)).toMatchObject({ status: "Brouillon", version: 2, previous_id: v1, accepted_at: null });
    expect((await quoteRow(v2)).number).toBe(`${(await quoteRow(v1)).number}-V2`);
    refused(await start(c), IMPOSSIBLE);
    expect(await row(c)).toMatchObject({ reception_confirmed_at: null, quote_validated_at: null });
    expect((await row(c)).reception_at).not.toBeNull();
    expect((await notices(c)).some((t) => t.includes("bloquée, devis plus accepté"))).toBe(true);
    refused(await act("accept", v1, await accord(c)), "ne peut plus");
    ok(await act("accept", await finalize(v2), await accord(c)));
    await receive(c);
    expect((await row(c)).reception_quote_id).toBe(v2);
  });

  it("appel direct sans devis accepté : refusé à chaque porte, y compris pour le rôle de service", async () => {
    const c = await openCase(plate());
    const forged = { reception_origin: "devis", received_at: new Date().toISOString(), received_by: ids.super_admin };
    for (const client of [by.super_admin, by.accueil]) expect((await client.from("cases").update(forged).eq("id", c)).error).not.toBeNull();
    refused(await admin().from("cases").update(forged).eq("id", c), IMPOSSIBLE);
    refused(await admin().from("cases").update({ reception_origin: "historique" }).eq("id", c), "invalide");
    refused(await admin().from("cases").insert({ plate: plate(), brand: "M", model: "T", client_name: "X", reception_origin: "historique" }), "avant la réception");
    refused(await admin().from("cases").update({ returned_at: new Date().toISOString() }).eq("id", c), "pas été réceptionné");
    refused(await by.super_admin.rpc("waive_reception", { p_case: c, p_reason: "Motif suffisant" }), "Aucune dérogation");
    refused(await by.super_admin.rpc("authorize_return", { p_case: c, p_reason: "Motif suffisant" }), "pas été réceptionné");
    refused(await by.accueil.rpc("send_to_workshop", { p_case: c }), "");
    refused(await by.accueil.rpc("case_action", { p_action: "return", p_id: c, p_data: {} }), "pas été réceptionné");
    expect((await row(c)).reception_origin).toBe("");
    const guest = createClient(URL, ANON, opts);
    for (const [fn, args] of [["reception_gate", { p_case: c }], ["plan_visit", { p_case: c, p_kind: "estimation", p_at: null }], ["drop_extra_task", { p_task: c, p_reason: "Intrus" }]] as const) expect((await guest.rpc(fn, args as never)).error, fn).not.toBeNull();
    for (const [fn, args] of [["reception_check", { p_case: c }], ["assert_reception", { p_case: c }], ["sync_case_quote", { p_case: c }], ["quote_state_of", { p_case: c }], ["current_quote", { p_case: c }], ["remove_unstarted_task", { p_task: c, p_reason: "x" }], ["quote_action_base", { p_action: "save", p_id: null, p_data: {} }]] as const)
      expect((await by.super_admin.rpc(fn, args as never)).error, fn).not.toBeNull();
  });

  it("utilisateur non autorisé : ni réception, ni rendez-vous, ni vérification", async () => {
    const c = await openCase(plate());
    await acceptedQuote(c);
    refused(await start(c, "technicien"), "");
    refused(await visit(c, "reception", true, "technicien"), "Réservé");
    refused(await by.technicien.rpc("reception_gate", { p_case: c }), "Réservé");
    expect(ok(await by.technicien.from("cases").select("id").eq("id", c))).toHaveLength(0);
  });

  it("tentative refusée : inscrite au dossier avec son auteur, signalée une seule fois", async () => {
    const c = await openCase(plate());
    for (let i = 0; i < 3; i++) ok(await by.accueil.rpc("reception_gate", { p_case: c }));
    const tries = (await events(c)).filter((e) => e.title.startsWith("Tentative de réception bloquée"));
    expect(tries).toHaveLength(3);
    expect(tries[0]!.actor_id).toBe(ids.accueil);
    expect((await notices(c)).filter((t) => t.startsWith("Tentative de réception bloquée"))).toHaveLength(1);
  });

  it("annulation du devis pendant la réception : jamais de véhicule reçu sans devis accepté", async () => {
    for (let i = 0; i < 6; i++) {
      const c = await openCase(plate());
      const q = await acceptedQuote(c);
      const sheet = await draftReception(c, by.accueil);
      const [signed, cancelled] = await Promise.all([signReception(sheet, by.accueil), act("cancel", q, { reason: "Annulation simultanée" })]);
      expect(!!signed.error, `${signed.error?.message} / ${cancelled.error?.message}`).toBe(!cancelled.error);
      const c2 = await row(c), q2 = await quoteRow(q);
      expect([c2.reception_origin, q2.status]).toEqual(signed.error ? ["", "Annulé"] : ["devis", "Accepté"]);
    }
  });

  it("deux signatures simultanées : une seule réception", async () => {
    const c = await openCase(plate());
    await acceptedQuote(c);
    const sheet = await draftReception(c, by.accueil);
    const both = await Promise.all([signReception(sheet, by.accueil), signReception(sheet, by.chef_atelier)]);
    expect(both.filter((r) => !r.error)).toHaveLength(1);
    expect((await events(c)).filter((e) => e.title.startsWith("Véhicule réceptionné"))).toHaveLength(1);
  });

  it("travaux préparés avant la réception, commencés seulement après", async () => {
    const c = await openCase(plate());
    await acceptedQuote(c);
    const t = await task(c);
    refused(await work(t), "Véhicule non réceptionné");
    refused(await work(t, "finish"), "Véhicule non réceptionné");
    refused(await by.chef_atelier.rpc("case_action", { p_action: "task_status", p_id: t, p_data: { status: "En cours de réparation" } }), "Véhicule non réceptionné");
    refused(await admin().from("tasks").update({ timer_started_at: new Date().toISOString() }).eq("id", t), "Véhicule non réceptionné");
    expect(await status(c)).toBe("Réception à planifier");
    await receive(c);
    ok(await work(t));
    expect(await status(c)).toBe("En réparation");
  });

  it("travail supplémentaire : seul lui est bloqué jusqu’à l’accord sur le devis complémentaire", async () => {
    const c = await receivedCase(plate());
    const first = (await row(c)).reception_quote_id as string;
    const agreed = await task(c);
    ok(await work(agreed));
    const extra = await task(c, { title: "Remplacer le renfort", needs_quote: true });
    refused(await work(extra), "devis complémentaire");
    refused(await admin().from("tasks").update({ status: "En cours de réparation" }).eq("id", extra), "devis complémentaire");
    const q = await saveQuote(c, [{ kind: "T1", label: "Remplacer le renfort", qty: 2, unit_price: 80 }]);
    expect((await quoteRow(q)).kind).toBe("complementaire");
    ok(await by.chef_atelier.rpc("plan_quote_work", { p_case: c, p_items: [{ task_id: extra, lines: [{ quote_id: q, line: 0 }] }] as never }));
    refused(await work(extra), "complémentaire");
    expect(ok(await by.technicien.from("tasks").select("quote_hold").eq("id", extra).single())).toEqual({ quote_hold: true });
    ok(await work(agreed, "pause"));
    ok(await act("accept", await finalize(q), await accord(c)));
    ok(await work(extra));
    // Le devis initial et la réception n’ont pas bougé
    expect(await row(c)).toMatchObject({ reception_quote_id: first, reception_origin: "devis" });
    expect(await quoteRow(first)).toMatchObject({ status: "Accepté", accepted_amount: 120 });
    refused(await act("cancel", first, { reason: "Trop tard" }), "réceptionné sur ce devis");
    refused(await act("revise", first, { reason: "Trop tard" }), "complémentaire");
  });

  it("devis complémentaire refusé : le travail en plus est retiré, le reste continue", async () => {
    const c = await receivedCase(plate());
    const agreed = await task(c);
    const q = await saveQuote(c, [{ kind: "T1", label: "Option", qty: 1, unit_price: 50 }]);
    ok(await by.chef_atelier.rpc("plan_quote_work", { p_case: c, p_items: [{ title: "Option", category: "Peinture", lines: [{ quote_id: q, line: 0 }] }] as never }));
    ok(await act("refuse", q));
    expect(ok(await admin().from("tasks").select("id").eq("case_id", c)).map((t) => t.id)).toEqual([agreed]);
    ok(await work(agreed));
    const loose = await task(c, { needs_quote: true });
    refused(await by.chef_atelier.rpc("drop_extra_task", { p_task: agreed, p_reason: "Erreur" }), "supplémentaire");
    ok(await by.chef_atelier.rpc("drop_extra_task", { p_task: loose, p_reason: "Client non intéressé" }));
  });

  it("dossier sans suite : classé avec un motif, jamais si le devis est accepté, et réouvrable", async () => {
    const c = await openCase(plate());
    const q = await acceptedQuote(c);
    refused(await by.administratif.rpc("close_case", { p_case: c, p_note: "Client parti" }), "Annulez d’abord");
    ok(await act("cancel", q, { reason: "Client parti" }));
    refused(await by.administratif.rpc("close_case", { p_case: c, p_note: "" }), "sans suite");
    ok(await by.administratif.rpc("close_case", { p_case: c, p_note: "Client parti ailleurs" }));
    expect(await status(c)).toBe("Classé sans suite");
    ok(await by.administratif.rpc("reopen_closed_case", { p_case: c }));
    expect(await status(c)).toBe("Devis à préparer");
  });

  it("parcours complet : devis, accord, réception, travaux, contrôle, restitution", async () => {
    const c = await openCase(plate());
    await acceptedQuote(c);
    const t = await task(c);
    await receive(c);
    ok(await by.accueil.rpc("send_to_workshop", { p_case: c }));
    ok(await work(t));
    ok(await work(t, "finish"));
    expect(await status(c)).toBe("En attente de contrôle qualité");
    ok(await by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: true, p_rework: { checks: await goodChecks() } }));
    expect(await status(c)).toBe("Prêt à restituer");
    ok(await by.administratif.rpc("confirm_billing", { p_case: c, p_reason: "Facture à suivre" }));
    ok(await by.super_admin.rpc("authorize_return", { p_case: c, p_reason: "Client pressé, essai fictif" }));
    ok(await by.accueil.rpc("case_action", { p_action: "return", p_id: c, p_data: {} }));
    expect(await status(c)).toBe("Restitué");
  });
});
