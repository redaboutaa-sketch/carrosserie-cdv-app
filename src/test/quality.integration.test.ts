/** Qualité des données : règles par étape, doublons, exceptions, tableau de bord. Supabase JETABLE uniquement. */
import { createClient } from "@supabase/supabase-js";
import { emails, names, phones, plates, sirets } from "./quality-cases";
import { beforeAll, describe, expect, it } from "vitest";
import { acceptedQuote, draftReception, finalize, openCase, photo, saveQuote, service, signReception } from "./flow";

const URL = process.env["SUPABASE_IT_URL"] ?? "", ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "", SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!", run = Date.now().toString(36).slice(-5);
const who = ["responsable", "accueil", "administratif", "chef_atelier", "technicien"] as const;

describe.skipIf(!(URL && ANON && SERVICE))("qualité des données", { timeout: 40_000 }, () => {
  const by = {} as Record<(typeof who)[number], ReturnType<typeof service>>, ids = {} as Record<(typeof who)[number], string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = <R extends { data: any; error: unknown }>(r: R) => { expect((r.error as { message: string } | null)?.message ?? "").toBe(""); return r.data as NonNullable<R["data"]>; };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  let n = 0;
  const seq = () => String(Date.now() % 1e6).padStart(6, "0") + String(++n % 100).padStart(2, "0");
  const person = (patch: object = {}) => { const s = seq(); return { kind: "Particulier", first_name: "Zoé", last_name: "D’Essai-Été", phone: `06${s}`, email: `z${s}.${run}@example.test`, country: "FR", ...patch }; };
  const customer = (patch: object = {}, id?: string) => by.accueil.rpc("save_customer", { p_data: person(patch), ...(id ? { p_id: id } : {}) });
  const letters = () => { const a = "ABCDEFGHJKLMNPQRSTVWXYZ", v = Date.now() + ++n; return a[v % 23]! + a[Math.floor(v / 23) % 23]!; };
  const plate = () => `${letters()}-${String((Date.now() + n) % 1000).padStart(3, "0")}-${letters()}`;
  const vin = () => `VF1${(run + seq()).toUpperCase().replace(/[IOQ]/g, "X").padEnd(14, "0").slice(0, 14)}`;
  const vehicle = (owner: string, patch: object = {}) => by.accueil.rpc("save_vehicle", { p_data: { customer_id: owner, plate: plate(), brand: "Marque", model: "Berline", ...patch } });
  const issues = async (c: string, gate: number) => ((ok(await by.accueil.rpc("case_quality", { p_case: c })) as { checks: { code: string; gate: number; state: string; exception: string | null }[] }).checks).filter((k) => k.gate > 0 && k.gate <= gate && !["ok", "sans_objet"].includes(k.state) && !k.exception).map((k) => k.code);
  const set = async (table: string, id: string, patch: object) => ok(await service().from(table).update(patch).eq("id", id).select("id"));

  beforeAll(async () => {
    await Promise.all(who.map(async (role) => {
      const email = `q-${role}-${run}@example.test`;
      const u = ok(await service().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true })).user!;
      ok(await service().from("user_roles").insert({ user_id: u.id, role }).select());
      by[role] = createClient(URL, ANON, opts); ids[role] = u.id;
      ok(await by[role].auth.signInWithPassword({ email, password: PASSWORD }));
    }));
  }, 60_000);

  it("client particulier : nom, prénom, téléphone, e-mail et pays exigés par l’API", async () => {
    for (const [patch, text] of [[{ last_name: "" }, "le nom"], [{ first_name: " " }, "prénom"], [{ phone: "" }, "téléphone"], [{ phone: "0612" }, "téléphone"], [{ email: "" }, "e-mail"], [{ email: "a@b" }, "e-mail"], [{ email: "inconnu@gmail.com" }, "e-mail"], [{ country: "" }, "pays"], [{ last_name: "N/A" }, "le nom"], [{ first_name: "test" }, "prénom"]] as const) refused(await customer(patch), text);
    const id = ok(await customer({ phone: `+33 (0)6 ${seq()}`, email: `  Zoe.${run}@Example.TEST ` })) as string;
    const row = ok(await service().from("customers").select("*").eq("id", id).single());
    expect(row).toMatchObject({ name: "Zoé D’Essai-Été", email: `zoe.${run}@example.test` });
    expect(row.phone_e164).toMatch(/^\+336\d{8}$/);
    // Une valeur valable ne peut pas être effacée, un champ non envoyé n’est pas touché.
    refused(await by.accueil.rpc("save_customer", { p_id: id, p_data: { phone: "" } }), "téléphone");
    ok(await by.accueil.rpc("save_customer", { p_id: id, p_data: { city: "Lille" } }));
    expect(ok(await service().from("customers").select("phone,city").eq("id", id).single())).toMatchObject({ phone: row.phone, city: "Lille" });
    refused(await by.technicien.rpc("save_customer", { p_data: person() }), "Réservé");
    refused(await createClient(URL, ANON, opts).rpc("save_customer", { p_data: person() }), "permission denied");
  });
  it("client professionnel : raison sociale et SIRET ; étranger sans SIRET", async () => {
    refused(await customer({ kind: "Professionnel" }), "raison sociale");
    refused(await customer({ kind: "Professionnel", company: "Essai SARL" }), "SIRET");
    refused(await customer({ kind: "Professionnel", company: "Essai SARL", siret: "73282932000075" }), "SIRET");
    ok(await customer({ kind: "Professionnel", company: "Essai NV", country: "BE", phone: `+3247${seq().slice(0, 7)}` }));
    ok(await customer({ kind: "Professionnel", company: "Essai SARL", siret: "732 829 320 00074", duplicate_reason: "Essai rejoué" }));
  });
  it("ancienne fiche incomplète : modifiable, sans valeur inventée ni nom perdu", async () => {
    const id = ok(await service().from("customers").insert({ name: "Ancien Client" }).select("id").single()).id;
    ok(await by.accueil.rpc("save_customer", { p_id: id, p_data: { city: "Lille" } }));
    expect(ok(await service().from("customers").select("name,phone,email,country").eq("id", id).single())).toEqual({ name: "Ancien Client", phone: "", email: "", country: "" });
    refused(await by.accueil.rpc("save_customer", { p_id: id, p_data: { phone: "12" } }), "téléphone");
  });
  it("doublons : alerte, création assumée et tracée, deux créations simultanées", async () => {
    const p = person(); const id = ok(await by.accueil.rpc("save_customer", { p_data: p })) as string;
    refused(await customer({ phone: p.phone }), "existe peut-être déjà");
    refused(await customer({ email: p.email.toUpperCase() }), "existe peut-être déjà");
    ok(await customer({ phone: p.phone, duplicate_reason: "Conjoint, même téléphone" }));
    expect((ok(await by.accueil.rpc("customer_matches", { p_data: { phone: p.phone }, p_id: id })) as unknown[]).length).toBe(1);
    const same = person(); const both = await Promise.all([1, 2].map(() => by.accueil.rpc("save_customer", { p_data: same })));
    expect(both.filter((r) => !r.error)).toHaveLength(1);
  });
  it("fusion : administrateur seulement, rien n’est effacé", async () => {
    const [a, b] = [ok(await customer()) as string, ok(await customer()) as string], v = ok(await vehicle(b)) as string;
    refused(await by.accueil.rpc("merge_customers", { p_keep: a, p_drop: b, p_reason: "même personne" }), "administrateur");
    ok(await by.responsable.rpc("merge_customers", { p_keep: a, p_drop: b, p_reason: "même personne" }));
    expect(ok(await service().from("vehicles").select("customer_id").eq("id", v).single()).customer_id).toBe(a);
    expect(ok(await service().from("customers").select("merged_into,phone").eq("id", b).single())).toMatchObject({ merged_into: a });
    refused(await by.responsable.rpc("merge_customers", { p_keep: a, p_drop: b, p_reason: "même personne" }), "déjà fusionnée");
    refused(await vehicle(b), "client existant");
  });
  it("immatriculation : SIV, FNI, cas particulier justifié ; VIN : format et doublon", async () => {
    const o = ok(await customer()) as string, k = plate().replace(/-/g, "").toLowerCase();
    const id = ok(await vehicle(o, { plate: k })) as string;
    expect(ok(await service().from("vehicles").select("plate").eq("id", id).single()).plate).toMatch(/^[A-Z]{2}-\d{3}-[A-Z]{2}$/);
    refused(await vehicle(o, { plate: "B-MW 1234" }), "Immatriculation non reconnue");
    refused(await vehicle(o, { plate: "B-MW 1234", plate_kind: "etrangere" }), "Immatriculation non reconnue");
    ok(await vehicle(o, { plate: `B-MW ${seq()}`, plate_kind: "etrangere", plate_note: "Véhicule allemand" }));
    refused(await vehicle(o, { brand: "" }), "marque"); refused(await vehicle(o, { model: "inconnu" }), "modèle");
    refused(await vehicle(o, { vin: "VF1" }), "VIN"); refused(await vehicle(o, { vin: "VF1IOQ00000000000" }), "VIN");
    const x = vin(); ok(await vehicle(o, { vin: x })); refused(await vehicle(o, { vin: x }), "figure déjà");
    refused(await vehicle(o, { first_registration: "2999-01-01" }), "première immatriculation");
  });
  it("changement de propriétaire et baisse du kilométrage : explicites et historisés", async () => {
    const [a, b] = [ok(await customer()) as string, ok(await customer()) as string], id = ok(await vehicle(a, { mileage: 50000 })) as string;
    const save = (p: object) => by.accueil.rpc("save_vehicle", { p_id: id, p_data: p });
    refused(await save({ customer_id: b }), "confirmez le changement"); ok(await save({ customer_id: b, change_owner: true }));
    refused(await save({ mileage: 40000 }), "inférieur au précédent"); ok(await save({ mileage: 40000, mileage_reason: "Erreur de saisie" }));
    const ev = ok(await service().from("registry_events").select("title,changes").eq("vehicle_id", id).order("created_at"));
    expect(ev.map((e) => e.title).join("|")).toContain("Changement de propriétaire");
    expect(ev.find((e) => e.title.startsWith("Changement"))?.changes).toMatchObject({ customer_id: [a, b] });
  });
  it("deux modifications simultanées : la seconde est prévenue", async () => {
    const id = ok(await customer()) as string, seen_at = ok(await service().from("customers").select("updated_at").eq("id", id).single()).updated_at;
    ok(await by.accueil.rpc("save_customer", { p_id: id, p_data: { city: "Lille", seen_at } }));
    refused(await by.accueil.rpc("save_customer", { p_id: id, p_data: { city: "Lens", seen_at } }), "modifiée entre-temps");
  });
  it("devis : adresse, prise en charge, dommages et photo avant la finalisation", async () => {
    const c = await openCase(`QA${run}1`, { care_mode: "", damage: "" }), row = ok(await service().from("cases").select("customer_id").eq("id", c).single());
    ok(await service().storage.from("dossiers").remove(((await service().storage.from("dossiers").list(c)).data ?? []).map((f) => `${c}/${f.name}`)));
    await set("customers", row.customer_id, { postal_code: "" });
    const q = await saveQuote(c, [{ kind: "T1", label: "Débosselage", qty: 1, unit_price: 100 }]);
    await expect(finalize(q)).rejects.toThrow(/adresse.*dommages.*photo.*prend en charge/s);
    await set("customers", row.customer_id, { postal_code: "59000" }); await photo(c);
    ok(await by.accueil.rpc("save_case_quality", { p_case: c, p_data: { care_mode: "particulier", damage: "Aile enfoncée" } }));
    await finalize(q);
  });
  it("assurance : champs exigés seulement si elle prend en charge, accord avant les travaux", async () => {
    const c = await openCase(`QA${run}2`, { care_mode: "assurance" }), q = await saveQuote(c);
    await expect(finalize(q)).rejects.toThrow(/compagnie.*sinistre.*date/s);
    const save = (claim: object) => by.accueil.rpc("save_case_quality", { p_case: c, p_data: { claim } });
    refused(await save({ insurer: "Assureur fictif", number: "S-1", date: "2999-01-01" }), "future");
    ok(await save({ insurer: "Assureur fictif", number: "S-1", date: "2026-12-01" })); await finalize(q);
    expect(await issues(c, 7)).toEqual(expect.arrayContaining(["dossier.repartition", "dossier.accord_assurance"]));
    refused(await save({ insurer: "Assureur fictif", number: "S-1", date: "2026-12-01", approval: "recu" }), "référence");
    ok(await save({ insurer: "Assureur fictif", number: "S-1", date: "2026-12-01", approval: "recu", approval_ref: "ACC-9", deductible: 100, covered: 50 }));
    expect(await issues(c, 7)).not.toContain("dossier.accord_assurance");
  });
  it("réception : devis accepté d’abord, puis énergie, couleur et mise en circulation ; VIN facultatif", async () => {
    const c = await openCase(`QA${run}3`), v = ok(await service().from("cases").select("vehicle_id").eq("id", c).single()).vehicle_id;
    refused(await by.accueil.rpc("start_inspection", { p_case: c, p_kind: "reception" }), "tant que le devis n’a pas été accepté");
    await acceptedQuote(c); await set("vehicles", v, { vin_note: "", energy: "", color: "", first_registration: null });
    const i = await draftReception(c); refused(await signReception(i), "Réception impossible");
    ok(await by.accueil.rpc("save_vehicle", { p_id: v, p_data: { energy: "Diesel", color: "Bleu", first_registration: "2019-05-02" } }));
    expect(ok(await service().from("vehicles").select("vin, vin_note").eq("id", v).single())).toEqual({ vin: "", vin_note: "" });
    expect(await issues(c, 6)).toEqual([]);
    ok(await signReception(i));
    expect(ok(await service().from("vehicles").select("mileage").eq("id", v).single()).mileage).toBe(1300);
  });
  it("exceptions : administrateur, motif, règles autorisées ; jamais sur le devis accepté", async () => {
    const c = await openCase(`QA${run}4`, { damage: "" }), q = await saveQuote(c, [{ kind: "T1", label: "Débosselage", qty: 1, unit_price: 100 }]);
    await expect(finalize(q)).rejects.toThrow(/dommages/);
    const grant = (p_rule: string, p_reason = "Dommages décrits par l’expert", w: "responsable" | "accueil" = "responsable") => by[w].rpc("grant_exception", { p_case: c, p_rule, p_reason });
    refused(await grant("dossier.dommages", undefined, "accueil"), "administrateur"); refused(await grant("dossier.dommages", "court"), "Motivez");
    refused(await grant("devis.accepte"), "Aucune exception"); refused(await grant("vehicule.vin"), "Aucune exception");
    const e = ok(await grant("dossier.dommages")) as string; refused(await grant("dossier.dommages"), "déjà active");
    await finalize(q); expect(await issues(c, 3)).toEqual([]);
    ok(await by.responsable.rpc("revoke_exception", { p_id: e })); expect(await issues(c, 3)).toEqual(["dossier.dommages"]);
    expect((await by.responsable.from("data_exceptions").delete().eq("id", e)).error?.message).toContain("permission denied");
    refused(await by.accueil.rpc("start_inspection", { p_case: c, p_kind: "reception" }), "tant que le devis n’a pas été accepté");
  });
  it("travaux, contrôle qualité et facture : bloqués par l’API tant que le dossier est incomplet", async () => {
    const c = await openCase(`QA${run}5`), v = ok(await service().from("cases").select("vehicle_id").eq("id", c).single()).vehicle_id;
    const q = await acceptedQuote(c, [{ kind: "Peinture", label: "Peinture aile", qty: 1, unit_price: 100 }]);
    const t = ok(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: c, p_data: { title: "Peindre", category: "Peinture", assignee_id: ids.technicien } })) as string;
    refused(await by.technicien.rpc("task_action", { p_id: t, p_action: "start", p_data: {} }), "non réceptionné");
    ok(await signReception(await draftReception(c))); await set("vehicles", v, { paint_code: "" });
    refused(await by.technicien.rpc("task_action", { p_id: t, p_action: "start", p_data: {} }), "code peinture");
    await set("vehicles", v, { paint_code: "GF01" }); ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "start", p_data: {} })); ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "finish", p_data: {} }));
    refused(await by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: true }), "tous les points");
    const list = ok(await service().from("inspection_checklist").select("label").eq("active", true).eq("phase", "controle").eq("scope", "toutes"));
    ok(await by.chef_atelier.rpc("quality_check", { p_case: c, p_ok: true, p_rework: { checks: list.map((k) => ({ label: k.label, result: "conforme" })) } }));
    const d = ok(await by.administratif.rpc("invoice_draft_action", { p_action: "from_quote", p_id: q, p_data: {} })) as string;
    const row = ok(await service().from("invoice_drafts").select("*").eq("id", d).single());
    ok(await by.administratif.rpc("invoice_draft_action", { p_action: "save", p_id: d, p_data: { ...row, customer_address: "", mileage: 1300 } }));
    const issue = () => by.administratif.rpc("invoice_draft_action", { p_action: "issue", p_id: d, p_data: {} });
    refused(await issue(), "adresse du client");
    const amount = (unit_price: number) => by.administratif.rpc("invoice_draft_action", { p_action: "save", p_id: d, p_data: { ...row, customer_address: "1 rue de l’Essai, 59000 Lille", mileage: 1300, lines: [{ ...row.lines[0], unit_price }] } });
    ok(await amount(150)); refused(await issue(), "diffère du devis accepté"); ok(await amount(100)); ok(await issue());
  });
  it("véhicule déjà à l’atelier : averti, jamais arrêté", async () => {
    const c = await openCase(`QA${run}6`, { care_mode: "", quality_grace: true }); await acceptedQuote(c);
    expect(await issues(c, 3)).toContain("dossier.prise_en_charge");
    ok(await signReception(await draftReception(c)));
  });
  it("mêmes formats acceptés par la base et par l’écran", async () => {
    const id = ok(await customer()) as string, db = service();
    for (const [v, e164] of phones) expect(ok(await db.from("customers").update({ phone: v }).eq("id", id).select("phone_e164"))[0]?.phone_e164, v).toBe(e164);
    const label = { siret: "client.siret", name: "client.nom", email: "client.email" };
    const c = await openCase(`QA${run}7`), owner = ok(await db.from("cases").select("customer_id,vehicle_id").eq("id", c).single());
    const state = async (code: string) => (ok(await by.accueil.rpc("case_quality", { p_case: c })) as { checks: { code: string; state: string }[] }).checks.find((k) => k.code === code)!.state === "ok";
    await set("customers", owner.customer_id, { kind: "Professionnel", company: "Essai" });
    for (const [v, good] of sirets) { await set("customers", owner.customer_id, { siret: v }); expect(await state(label.siret), v).toBe(good); }
    for (const [v, good] of names) { await set("customers", owner.customer_id, { last_name: v }); expect(await state(label.name), v).toBe(good); }
    for (const [v, good] of emails) { await set("customers", owner.customer_id, { email: v }); expect(await state(label.email), v).toBe(good); }
    await set("vehicles", owner.vehicle_id, { plate_kind: "" });
    for (const [v, good] of plates.filter(([p]) => p)) { await set("vehicles", owner.vehicle_id, { plate: `${v}` }); expect(await state("vehicule.immatriculation"), v).toBe(!!good); }
    await set("vehicles", owner.vehicle_id, { plate: `QA${run}7`, plate_kind: "provisoire" });
  });
  it("assurance invisible des techniciens ; adresse rejetée : plus d’envoi", async () => {
    const c = await openCase(`QA${run}8`, { care_mode: "mixte" });
    refused(await by.chef_atelier.rpc("save_case_quality", { p_case: c, p_data: { claim: { insurer: "X" } } }), "réservées");
    ok(await by.accueil.rpc("save_case_quality", { p_case: c, p_data: { claim: { insurer: "Assureur fictif", number: "S-2", date: "2026-12-01", covered: 10, deductible: 0 } } }));
    ok(await service().from("tasks").insert({ case_id: c, title: "Fictive", category: "Peinture", assignee_id: ids.technicien }).select("id"));
    expect(ok(await by.technicien.from("cases").select("id").eq("id", c))).toHaveLength(1);
    expect(ok(await by.technicien.from("case_claims").select("*"))).toEqual([]);
    expect(ok(await by.accueil.from("case_claims").select("data").eq("case_id", c))).toHaveLength(1);
    const q = await finalize(await saveQuote(c, undefined, { customer_email: "client@example.test" })), who = ok(await service().from("cases").select("customer_id").eq("id", c).single()).customer_id;
    ok(await by.accueil.rpc("set_email_rejected", { p_customer: who, p_rejected: true }));
    refused(await by.administratif.rpc("claim_quote_send", { p_quote: q }), "rejetée");
  });
  it("tableau de bord : droits, indice et évolution ; le score n’ouvre aucun blocage", async () => {
    refused(await by.technicien.rpc("record_quality"), "Réservé"); refused(await by.accueil.rpc("quality_board"), "Réservé");
    const b = ok(await by.responsable.rpc("record_quality")) as { score: number; rows: unknown[]; rules: { count: number }[]; entities: Record<string, unknown> };
    expect(b.score).toBeGreaterThan(0); expect(b.score).toBeLessThanOrEqual(100); expect(Object.keys(b.entities).sort()).toEqual(["client", "dossier", "vehicule"]);
    expect((ok(await by.responsable.rpc("quality_board")) as { history: unknown[] }).history).toHaveLength(1);
    refused(await by.technicien.rpc("case_quality", { p_case: crypto.randomUUID() }), "Réservé");
    expect((await by.accueil.from("data_rules").update({ gate: 0 }).eq("code", "client.nom")).error?.message).toContain("permission denied");
  });
});
