/** Pilotage de l'atelier contre un Supabase JETABLE (jamais la production) : affectations, droits, chronomètres, blocages, dérogation. */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `w${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["responsable", "accueil", "chef_atelier", "technicien", "carrossier", "peintre"] as const;
type Who = (typeof who)[number];

describe.skipIf(!(URL && ANON && SERVICE))("pilotage de l’atelier", { timeout: 30_000 }, () => {
  type Client = ReturnType<typeof admin>;
  const by = {} as Record<Who, Client>;
  const ids = {} as Record<Who, string>;
  let caseId = "";

  const refused = (r: { error: { message: string } | null }, text: string) =>
    expect(r.error?.message ?? "accepté").toContain(text);
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const newCase = async (plate: string) =>
    ok(
      await admin()
        .from("cases")
        .insert({ plate, brand: "Marque", model: "Test", client_name: "Client Fictif", reception_waived_at: new Date().toISOString(), quote_validated_at: new Date().toISOString() })
        .select("id")
        .single(),
    ).id as string;
  const task = async (data: object, c = caseId, client: Client = by.chef_atelier) =>
    ok(await client.rpc("save_task", { p_id: null, p_case: c, p_data: { title: "Peinture fictive", category: "Peinture", ...data } })) as string;
  const edit = (id: string, data: object, client: Client = by.chef_atelier) =>
    client.rpc("save_task", { p_id: id, p_case: null, p_data: data });
  const act = (w: Who, id: string, action: string, data: object = {}) =>
    by[w].rpc("task_action", { p_id: id, p_action: action, p_data: data });
  const row = async (id: string) => ok(await admin().from("tasks").select("*").eq("id", id).single());
  const notices = async (w: Who, id: string) =>
    ok(await by[w].from("notifications").select("kind,title").eq("task_id", id).eq("recipient_id", ids[w]).order("created_at")).map((n) => n.kind);
  /** Recule le début du chronomètre pour simuler du temps passé. */
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  beforeAll(async () => {
    await Promise.all(
      who.map(async (role: Role & Who) => {
        const email = `${role}-${run}@example.test`;
        const { data, error } = await admin().auth.admin.createUser({
          email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: `Fictif ${role}` },
        });
        if (error) throw error;
        ok(await admin().from("user_roles").insert({ user_id: data.user.id, role }).select());
        by[role] = createClient(URL, ANON, opts);
        ids[role] = data.user.id;
        const signed = await by[role].auth.signInWithPassword({ email, password: PASSWORD });
        if (signed.error) throw signed.error;
      }),
    );
    caseId = await newCase("PI-001-LO");
  }, 60_000);

  it("dossier : responsable et équipe réservés à l’encadrement, historique et lecture immédiate", async () => {
    const save = (w: Who, data: object) => by[w].rpc("save_case_followup", { p_case: caseId, p_data: data });
    for (const w of ["accueil", "technicien"] as const) expect((await save(w, { manager_id: ids.technicien })).error).not.toBeNull();
    ok(await save("accueil", { priority: "haute", expected_return_date: "2027-01-15" }));
    expect(ok(await by.technicien.from("cases").select("id").eq("id", caseId))).toHaveLength(0);
    ok(await save("chef_atelier", { manager_id: ids.technicien, member_ids: [ids.carrossier, ids.technicien, ids.accueil] }));
    const c = ok(await by.technicien.from("cases").select("manager_id,priority,expected_return_date,case_members(person_id)").eq("id", caseId).single());
    expect(c).toMatchObject({ manager_id: ids.technicien, priority: "haute", expected_return_date: "2027-01-15" });
    // Le responsable n'est pas compté deux fois
    expect(c.case_members.map((m) => m.person_id).sort()).toEqual([ids.carrossier, ids.accueil].sort());
    ok(await save("chef_atelier", { member_ids: [ids.accueil] }));
    expect(ok(await by.carrossier.from("cases").select("id").eq("id", caseId))).toHaveLength(0);
    const log = ok(await by.accueil.from("assignment_log").select("person_id,part,added").eq("case_id", caseId).order("id"));
    expect(log).toContainEqual({ person_id: ids.technicien, part: "responsable", added: true });
    expect(log).toContainEqual({ person_id: ids.carrossier, part: "equipe", added: false });
    ok(await save("chef_atelier", { manager_id: "", member_ids: [] }));
    expect(ok(await by.technicien.from("cases").select("id").eq("id", caseId))).toHaveLength(0);
  });

  it("intervention : plusieurs techniciens, réaffectation, notifications ciblées", async () => {
    refused(await by.technicien.rpc("save_task", { p_id: null, p_case: caseId, p_data: { title: "X", category: "Peinture" } }), "Réservé");
    refused(await by.accueil.rpc("save_task", { p_id: null, p_case: caseId, p_data: { title: "X", category: "Peinture", assignee_id: ids.peintre } }), "réservée");
    refused(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: caseId, p_data: { title: "X", category: "Inconnue" } }), "catégorie");
    refused(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: caseId, p_data: { title: "X", category: "Peinture", assignee_id: ids.accueil } }), "Choisissez un technicien");
    refused(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: caseId, p_data: { title: "X", category: "Peinture", member_ids: [ids.peintre] } }), "technicien principal");
    const id = await task({ assignee_id: ids.peintre, member_ids: [ids.carrossier, ids.peintre], priority: "urgente", due_date: "2030-01-10", planned_minutes: 90 });
    expect(await row(id)).toMatchObject({ assignee_id: ids.peintre, urgent: true, planned_minutes: 90, due_date: "2030-01-10" });
    expect(ok(await by.carrossier.from("task_members").select("person_id").eq("task_id", id)).map((m) => m.person_id)).toEqual([ids.carrossier]);
    expect(await notices("peintre", id)).toEqual(["affectation"]);
    expect(await notices("carrossier", id)).toEqual(["affectation"]);
    // L'accueil planifie sans pouvoir changer le travail ni les personnes
    refused(await edit(id, { title: "Autre" }, by.accueil), "réservée");
    refused(await edit(id, { member_ids: [] }, by.accueil), "réservée");
    ok(await edit(id, { due_date: "2030-01-12" }, by.accueil));
    expect(await notices("peintre", id)).toEqual(["affectation", "modification"]);
    // Réaffectation : le renfort devient principal, l'ancien est prévenu et perd l'accès
    ok(await edit(id, { assignee_id: ids.carrossier }));
    expect(await notices("peintre", id)).toEqual(expect.arrayContaining(["reaffectation"]));
    expect(ok(await by.peintre.from("tasks").select("id").eq("id", id))).toHaveLength(0);
    expect(ok(await admin().from("task_members").select("person_id").eq("task_id", id))).toHaveLength(0);
    refused(await act("peintre", id, "start"), "non assignée");
    expect(ok(await admin().from("assignment_log").select("part").eq("task_id", id)).map((l) => l.part).sort()).toEqual(["principal", "principal", "principal", "renfort", "renfort"]);
  });

  it("chronomètre par personne, une seule intervention à la fois, correction motivée", async () => {
    const [id, other] = await Promise.all([
      task({ assignee_id: ids.peintre, member_ids: [ids.carrossier] }),
      task({ title: "Autre", assignee_id: ids.carrossier }),
    ]);
    ok(await act("peintre", id, "start"));
    ok(await act("carrossier", id, "start"));
    refused(await act("carrossier", other, "start"), "Mettez en pause");
    refused(await act("carrossier", id, "finish"), "technicien principal");
    // Même refus en contournant l'interface
    refused(await by.carrossier.rpc("case_action", { p_action: "task_status", p_id: id, p_data: { status: "Terminée" } }), "technicien principal");
    ok(await admin().from("tasks").update({ timer_started_at: ago(20) }).eq("id", id).select());
    ok(await act("peintre", id, "pause"));
    expect((await row(id)).worked_seconds).toBeGreaterThanOrEqual(1200);
    refused(await act("peintre", id, "pause"), "déjà en pause");
    ok(await act("peintre", id, "start"));
    refused(await act("peintre", id, "start"), "tourne déjà");
    // Terminer arrête tout le monde et garde le temps de chacun
    ok(await act("peintre", id, "finish"));
    const done = await row(id);
    expect(done).toMatchObject({ status: "Terminée", timer_started_at: null });
    expect(done.finished_at).not.toBeNull();
    const members = ok(await admin().from("task_members").select("timer_started_at").eq("task_id", id));
    expect(members).toEqual([{ timer_started_at: null }]);
    const log = async () => ok(await by.chef_atelier.from("task_time_log").select("person_id,seconds,kind").eq("task_id", id));
    expect(new Set((await log()).map((l) => l.person_id))).toEqual(new Set([ids.peintre, ids.carrossier]));
    expect((await log()).reduce((s, l) => s + l.seconds, 0)).toBe(done.worked_seconds);
    expect(ok(await by.carrossier.from("task_time_log").select("person_id").eq("task_id", id)).every((l) => l.person_id === ids.carrossier)).toBe(true);
    const fix = (w: Who, p_minutes: number, p_reason: string) => by[w].rpc("correct_task_time", { p_task: id, p_person: ids.peintre, p_minutes, p_reason });
    refused(await fix("peintre", 5, "Oubli"), "réservée");
    refused(await fix("accueil", 5, "Oubli"), "réservée");
    refused(await fix("chef_atelier", 5, ""), "motif");
    ok(await fix("chef_atelier", 45, "Pause déjeuner oubliée"));
    const rows = await log();
    expect(rows.filter((l) => l.person_id === ids.peintre).reduce((s, l) => s + l.seconds, 0)).toBe(2700);
    expect(rows.reduce((s, l) => s + l.seconds, 0)).toBe((await row(id)).worked_seconds);
    // Validation par l'encadrement, réouverture motivée
    refused(await act("peintre", id, "validate"), "réservée");
    ok(await act("chef_atelier", id, "validate"));
    refused(await by.peintre.rpc("case_action", { p_action: "task_status", p_id: id, p_data: { status: "À faire" } }), "validée");
    refused(await act("chef_atelier", id, "reopen"), "reste à faire");
    ok(await act("chef_atelier", id, "reopen", { reason: "Coulure à reprendre" }));
    expect(await row(id)).toMatchObject({ status: "À faire", validated_at: null, finished_at: null });
  });

  it("deux départs simultanés : une seule intervention démarre", async () => {
    const list = await Promise.all(["A", "B", "C"].map((title) => task({ title, assignee_id: ids.technicien })));
    const got = await Promise.all(list.map((id) => act("technicien", id, "start")));
    expect(got.filter((r) => !r.error)).toHaveLength(1);
    await act("technicien", list[got.findIndex((r) => !r.error)]!, "pause");
  });

  it("blocage motivé et ordre des travaux", async () => {
    const first = await task({ title: "Préparer", assignee_id: ids.carrossier });
    const second = await task({ title: "Peindre", assignee_id: ids.peintre, depends_on: [first] });
    refused(await act("peintre", second, "start"), "À faire avant : Préparer");
    refused(await edit(first, { depends_on: [second] }), "mutuellement");
    refused(await edit(second, { depends_on: [await task({}, await newCase("AU-001-TR"))] }), "même dossier");
    refused(await act("carrossier", first, "block"), "motif");
    ok(await act("carrossier", first, "start"));
    ok(await act("carrossier", first, "block", { reason: "Outil en panne" }));
    expect(await row(first)).toMatchObject({ status: "Bloquée", block_reason: "Outil en panne", timer_started_at: null });
    const lead = ok(await by.chef_atelier.from("notifications").select("kind,title").eq("task_id", first).eq("kind", "blocage"));
    expect(lead[0]?.title).toContain("Outil en panne");
    ok(await act("carrossier", first, "start"));
    expect(await row(first)).toMatchObject({ block_reason: "", blocked_at: null });
    ok(await act("carrossier", first, "finish"));
    ok(await act("peintre", second, "start"));
    ok(await act("peintre", second, "pause"));
  });

  it("commentaires et photos : personnes affectées et encadrement seulement, fichiers du dossier uniquement", async () => {
    const id = await task({ assignee_id: ids.peintre });
    const path = `${caseId}/interventions/${id}/photo.jpg`;
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    expect((await by.peintre.storage.from("dossiers").upload(path, jpg, { contentType: "image/jpeg" })).error).toBeNull();
    const add = (w: Who, p_body: string, p_files: string[] = []) => by[w].rpc("add_task_comment", { p_task: id, p_body, p_files });
    ok(await add("peintre", "Teinte vérifiée", [path]));
    ok(await add("accueil", "Le client passe à 17 h"));
    refused(await add("technicien", "Bonjour"), "non assignée");
    refused(await add("peintre", ""), "commentaire");
    refused(await add("peintre", "x", [`${caseId}/interventions/${id}/absent.jpg`]), "introuvable");
    refused(await add("peintre", "x", [`${caseId}/autre.jpg`]), "introuvable");
    expect(ok(await by.peintre.from("task_comments").select("body").eq("task_id", id))).toHaveLength(2);
    expect((await by.peintre.from("task_comments").insert({ task_id: id, author_id: ids.peintre, body: "direct" })).error).not.toBeNull();
    expect((await admin().from("task_time_log").delete().eq("task_id", id)).error).not.toBeNull();
  });

  it("réception signée : dommages et photos lisibles par le technicien du véhicule, pas la fiche elle-même", async () => {
    const c = await newCase("RE-001-CP");
    const insp = ok(await by.accueil.rpc("start_inspection", { p_case: c, p_kind: "reception" })) as string;
    const path = `${c}/${insp}/${crypto.randomUUID()}.jpg`;
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    for (const name of [path, path.replace(".jpg", "-p.jpg")])
      expect((await by.accueil.storage.from("etats-des-lieux").upload(name, jpg, { contentType: "image/jpeg" })).error).toBeNull();
    const photo = ok(await by.accueil.rpc("add_inspection_photo", { p_id: insp, p_slot: "dommage", p_path: path, p_damage: "d1" })) as string;
    const data = { at: "2026-12-25T08:00:00Z", mileage: 10, energy: "carburant", level: 50, reason: "Choc", keys: 1, damages: [{ id: "d1", view: "gauche", x: 0.2, y: 0.5, type: "rayure", note: "Aile" }] };
    ok(await by.accueil.rpc("save_inspection", { p_id: insp, p_revision: 0, p_data: data }).then((r) => ({ ...r, data: r.data ?? 1 })));
    const id = await task({ title: "Débosseler", category: "Débosselage", assignee_id: ids.technicien, damage_ids: ["d1"] }, c);
    expect((await by.technicien.rpc("case_reception", { p_case: c })).data).toBeNull();
    const signer = { name: "Client Fictif", consent: true, image: `data:image/png;base64,${"A".repeat(400)}` };
    const signed = await by.accueil.rpc("sign_inspection", { p_id: insp, p_revision: 1, p_photos: [photo], p_client: signer, p_staff: signer });
    expect(signed.error?.message ?? "").toBe("");
    const before = ok(await admin().from("inspections").select("*").eq("id", insp).single());
    const seen = ok(await by.technicien.rpc("case_reception", { p_case: c })) as { damages: unknown[]; photos: { path: string }[] };
    expect(seen.damages).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toContain("Client Fictif");
    expect((await by.technicien.storage.from("etats-des-lieux").createSignedUrl(path.replace(".jpg", "-p.jpg"), 60)).error).toBeNull();
    expect((await by.peintre.storage.from("etats-des-lieux").createSignedUrl(path, 60)).error).not.toBeNull();
    expect((await by.peintre.rpc("case_reception", { p_case: c })).error).not.toBeNull();
    expect(ok(await by.technicien.from("inspections").select("id").eq("id", insp))).toHaveLength(0);
    ok(await act("technicien", id, "start"));
    ok(await act("technicien", id, "finish"));
    expect(ok(await admin().from("inspections").select("*").eq("id", insp).single())).toEqual(before);
  });

  it("restitution : bloquée tant que des travaux restent ouverts, dérogation motivée de l’administrateur", async () => {
    const c = await newCase("DE-001-RO");
    const id = await task({ assignee_id: ids.technicien }, c);
    ok(await act("technicien", id, "start"));
    const back = (w: Who) => by[w].rpc("case_action", { p_action: "return", p_id: c, p_data: {} });
    refused(await back("chef_atelier"), "terminées");
    const allow = (w: Who, p_reason: string) => by[w].rpc("authorize_return", { p_case: c, p_reason });
    for (const w of ["chef_atelier", "accueil", "technicien"] as const) refused(await allow(w, "Le client insiste"), "réservée");
    refused(await allow("responsable", "ok"), "motif");
    ok(await allow("responsable", "Le client reprend son véhicule avant la fin"));
    // Un nouveau travail annule la dérogation
    await task({ title: "Supplément" }, c);
    refused(await back("accueil"), "terminées");
    ok(await allow("responsable", "Le client reprend son véhicule avant la fin"));
    ok(await back("accueil"));
    expect(await row(id)).toMatchObject({ timer_started_at: null });
    refused(await act("technicien", id, "start"), "restitué");
    refused(await edit(id, { title: "Après" }), "restitué");
    const events = ok(await admin().from("events").select("title").eq("case_id", c)).map((e) => e.title).join("\n");
    expect(events).toContain("par dérogation : Le client reprend");
  });

  it("retards signalés une seule fois ; lecture des notifications propre à chacun", async () => {
    const id = await task({ assignee_id: ids.peintre, due_date: "2026-01-05" });
    const pulse = async (w: Who) => ok(await by[w].rpc("workshop_pulse")) as { unread: number };
    await Promise.all([pulse("peintre"), pulse("accueil"), pulse("chef_atelier")]);
    expect((await notices("peintre", id)).filter((k) => k === "retard")).toHaveLength(1);
    expect(ok(await by.accueil.from("notifications").select("id").eq("task_id", id).eq("kind", "retard").is("recipient_id", null))).toHaveLength(1);
    const before = (await pulse("chef_atelier")).unread;
    expect(before).toBeGreaterThan(0);
    expect((await by.accueil.rpc("mark_notifications_read", {})).error).toBeNull();
    expect((await pulse("accueil")).unread).toBe(0);
    expect((await pulse("chef_atelier")).unread).toBe(before);
  });

  it("catégories administrables sans perte de l’existant", async () => {
    const read = async () => ok(await by.accueil.from("task_categories").select("id,name").eq("active", true).order("position"));
    const items = await read();
    refused(await by.chef_atelier.rpc("save_task_categories", { p_items: items }), "Réservé");
    const id = await task({ category: "Nettoyage" });
    const renamed = items.map((i) => (i.name === "Nettoyage" ? { ...i, name: `Lavage ${run}` } : i));
    const set = (p_items: object[]) => by.responsable.rpc("save_task_categories", { p_items });
    expect((await set([...renamed, { name: "Vernis" }])).error).toBeNull();
    expect((await row(id)).category).toBe(`Lavage ${run}`);
    refused(await set(items.map((i) => (i.name === "Démontage" ? { ...i, name: "Remontage" } : i))), "existe déjà");
    expect((await set(items)).error).toBeNull();
    expect((await row(id)).category).toBe("Nettoyage");
    expect((await read()).map((i) => i.name)).toEqual(items.map((i) => i.name));
  });

  it("rentabilité : chaque personne au coût horaire qui la concerne", async () => {
    const c = await newCase("CO-001-UT");
    const id = await task({ assignee_id: ids.peintre, member_ids: [ids.carrossier] }, c);
    ok(await admin().from("labor_costs").insert([
      { person_id: ids.peintre, hourly_cost: 30, effective_from: "2020-01-01" },
      { person_id: ids.carrossier, hourly_cost: 20, effective_from: "2020-01-01" },
    ]).select());
    for (const p of ["peintre", "carrossier"] as const)
      ok(await by.chef_atelier.rpc("correct_task_time", { p_task: id, p_person: ids[p], p_minutes: 60, p_reason: "Saisie manuelle" }).then((r) => ({ ...r, data: 1 })));
    ok(await admin().from("quotes").insert({ case_id: c, customer_name: "Client Fictif", status: "Accepté", lines: [{ kind: "Pièce", label: "x", qty: 1, unit_price: 10 }] }).select());
    const report = ok(await by.responsable.rpc("profitability_report", { p_from: "2026-01-01", p_to: "2027-12-31" })) as { cases: { case_id: string }[] };
    expect(report.cases.find((x) => x.case_id === c)).toMatchObject({ worked_seconds: 7200, labor_cost: 50, uncosted_seconds: 0, planned_minutes: 60 });
  });

  it("compte désactivé : plus proposé, plus aucun chronomètre ouvert", async () => {
    const id = await task({ assignee_id: ids.peintre, member_ids: [ids.carrossier] });
    ok(await act("carrossier", id, "start"));
    expect((await by.responsable.rpc("set_staff_active", { p_user: ids.carrossier, p_active: false })).error).toBeNull();
    expect(ok(await admin().from("task_members").select("timer_started_at").eq("task_id", id))).toEqual([{ timer_started_at: null }]);
    const people = ok(await by.accueil.rpc("staff_directory")) as { id: string }[];
    expect(people.map((p) => p.id)).not.toContain(ids.carrossier);
    refused(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: caseId, p_data: { title: "X", category: "Peinture", assignee_id: ids.carrossier } }), "actif");
    refused(await by.chef_atelier.rpc("save_case_followup", { p_case: caseId, p_data: { member_ids: [ids.carrossier] } }), "actif");
    expect((await by.carrossier.from("tasks").select("id")).data ?? []).toHaveLength(0);
  });

  it("anonyme : aucune table ni fonction accessible", async () => {
    const anon = createClient(URL, ANON, opts);
    for (const t of ["case_members", "task_members", "task_comments", "task_time_log", "assignment_log", "task_categories", "notification_reads", "task_dependencies"])
      expect((await anon.from(t).select("*")).error, t).not.toBeNull();
    for (const [f, a] of [["workshop_pulse", {}], ["staff_directory", {}], ["case_reception", { p_case: caseId }], ["task_action", { p_id: caseId, p_action: "start" }]] as const)
      expect((await anon.rpc(f, a)).error, f).not.toBeNull();
  });
});
