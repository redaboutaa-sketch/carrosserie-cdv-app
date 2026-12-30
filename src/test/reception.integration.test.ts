/** Réception unifiée : dossier toujours relié, doublons, état des lieux d’entrée obligatoire. Supabase JETABLE uniquement. */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";
import { acceptedQuote, complete, fullVehicle, lastName, person, receive as enter } from "./flow";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `e${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["accueil", "administratif", "chef_atelier", "technicien"] as const;
type Who = (typeof who)[number];

describe.skipIf(!(URL && ANON && SERVICE))("réception unifiée", { timeout: 30_000 }, () => {
  const by = {} as Record<Who, ReturnType<typeof admin>>;
  const ids = {} as Record<Who, string>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  let n = 0;
  const plate = () => `${run}-${++n}`.toUpperCase();
  const receive = (w: Who, p: string, patch: object = {}) =>
    by[w].rpc("receive_vehicle", { p_data: { plate: p, vehicle: fullVehicle, customer: person(p), reason: "Choc avant fictif", mileage: "1200", ...patch } });
  const row = async (id: string) => ok(await admin().from("cases").select("*").eq("id", id).single());
  const close = async (id: string) => ok(await by.administratif.rpc("close_case", { p_case: id, p_note: "Dossier fictif sans suite" }).then((r) => ({ ...r, data: true })));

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

  it("nouveau client et véhicule : tout est créé et relié, ou rien", async () => {
    const p = plate();
    refused(await receive("technicien", p), "Réservé");
    refused(await receive("accueil", p, { reason: "" }), "motif");
    refused(await receive("accueil", p, { customer: {} }), "nom du client");
    refused(await receive("accueil", p, { vehicle: {} }), "marque");
    expect(ok(await admin().from("customers").select("id").eq("name", `Camille ${lastName(p)}`))).toHaveLength(0);
    const c = await row(ok(await receive("accueil", p, { expected_return_date: "2030-01-15" })) as string);
    const v = ok(await admin().from("vehicles").select("*").eq("id", c.vehicle_id).single());
    expect(c).toMatchObject({ client_name: `Camille ${lastName(p)}`, expected_return_date: "2030-01-15", mileage: 1200, sent_to_workshop_at: null });
    expect(v).toMatchObject({ plate: p, mileage: 1200 });
  });

  it("client et véhicule connus : réutilisés, sans doublon ; dossier ouvert signalé", async () => {
    const p = plate();
    const first = ok(await receive("administratif", p)) as string;
    const one = await row(first);
    refused(await receive("accueil", p, { customer: undefined }), "déjà ouvert");
    refused(await receive("accueil", p.replace(/-/g, " ").toLowerCase(), { customer: undefined }), "déjà ouvert");
    const second = await row(ok(await receive("accueil", p, { customer: undefined, duplicate_reason: "Second sinistre" })) as string);
    expect(second.vehicle_id).toBe(one.vehicle_id);
    await Promise.all([close(first), close(second.id)]);
    const third = await row(ok(await receive("chef_atelier", p, { customer: undefined, mileage: "900" })) as string);
    expect(third.vehicle_id).toBe(one.vehicle_id);
    // Le compteur du véhicule ne recule jamais
    expect(ok(await admin().from("vehicles").select("mileage").eq("id", one.vehicle_id).single()).mileage).toBe(1200);
    expect(ok(await admin().from("customers").select("id").eq("name", `Camille ${lastName(p)}`))).toHaveLength(1);
  });

  it("deux réceptions simultanées de la même plaque : une seule aboutit", async () => {
    const p = plate();
    const both = await Promise.all([receive("accueil", p), receive("administratif", p)]);
    expect(both.filter((r) => !r.error)).toHaveLength(1);
  });

  it("changement de propriétaire : jamais implicite", async () => {
    const p = plate();
    const c = await row(ok(await receive("accueil", p)) as string);
    await close(c.id);
    const buyer = { ...person(p), first_name: "Nouvel", last_name: "Acheteur", email: `acheteur-${lastName(p)}@example.test` };
    refused(await receive("accueil", p, { customer: buyer }), "autre client");
    const next = await row(ok(await receive("accueil", p, { customer: buyer, change_owner: "true" })) as string);
    expect(next.client_name).toBe("Nouvel Acheteur");
    expect((await row(c.id)).client_name).toBe(`Camille ${lastName(p)}`);
  });

  it("aucun dossier non relié, même par l’ancienne action", async () => {
    refused(await by.accueil.rpc("case_action", { p_action: "create", p_data: { plate: plate(), brand: "M", model: "T", client_name: "Sans fiche" } }), "Réception");
    const p = plate();
    await close(ok(await receive("accueil", p)) as string);
    const id = ok(await by.accueil.rpc("case_action", { p_action: "create", p_data: { plate: p, brand: "M", model: "T", client_name: "Avec fiche", reason: "Contrôle fictif" } })) as string;
    expect((await row(id)).vehicle_id).not.toBeNull();
  });

  it("travaux et transmission refusés avant la réception ; plus aucune dérogation", async () => {
    const id = ok(await receive("accueil", plate())) as string;
    await complete(id);
    await acceptedQuote(id);
    const task = ok(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: id, p_data: { title: "Peinture fictive", category: "Peinture", assignee_id: ids.technicien } })) as string;
    const start = () => by.technicien.rpc("task_action", { p_id: task, p_action: "start", p_data: {} });
    refused(await start(), "état des lieux d’entrée");
    refused(await by.accueil.rpc("send_to_workshop", { p_case: id }), "état des lieux d’entrée");
    for (const w of ["accueil", "administratif", "technicien"] as const) refused(await by[w].rpc("waive_reception", { p_case: id, p_reason: "Motif suffisant" }), "réservée");
    refused(await by.chef_atelier.rpc("waive_reception", { p_case: id, p_reason: "Véhicule remorqué, client absent" }), "Aucune dérogation");
    await enter(id);
    ok(await start());
    refused(await by.technicien.rpc("send_to_workshop", { p_case: id }), "Réservé");
    ok(await by.accueil.rpc("send_to_workshop", { p_case: id }));
    ok(await by.accueil.rpc("send_to_workshop", { p_case: id }));
    const events = ok(await admin().from("events").select("title").eq("case_id", id)).map((e) => e.title as string);
    expect(events.filter((t) => t === "Véhicule transmis à l’atelier")).toHaveLength(1);
  });

  it("faits du dossier : limités aux dossiers accessibles, sans montant", async () => {
    const mine = ok(await receive("accueil", plate())) as string, other = ok(await receive("accueil", plate())) as string;
    ok(await admin().from("tasks").insert({ case_id: mine, title: "Fictive", category: "Peinture", assignee_id: ids.technicien }).select("id"));
    ok(await by.administratif.rpc("quote_action", { p_action: "save", p_id: null, p_data: { case_id: mine, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines: [{ kind: "Autre", label: "Ligne fictive", qty: 1, unit_price: 777 }] } }));
    const facts = async (w: Who) => ok(await by[w].rpc("case_facts", { p_cases: [mine, other] })) as Record<string, { quote: object; billing: object | null; reception: string }>;
    const tech = await facts("technicien");
    expect(Object.keys(tech)).toEqual([mine]);
    expect(tech[mine]).toMatchObject({ quote: { status: "Brouillon" }, billing: null, reception: "aucun" });
    expect(tech[mine]!.quote).not.toHaveProperty("id");
    const chef = await facts("chef_atelier");
    expect(Object.keys(chef)).toHaveLength(2);
    expect(JSON.stringify(chef)).not.toContain("777");
    expect((await createClient(URL, ANON, opts).rpc("case_facts", { p_cases: [mine] })).error).not.toBeNull();
  });
});
