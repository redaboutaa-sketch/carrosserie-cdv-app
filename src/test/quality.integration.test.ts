/** Contrôle qualité avant notification client et spécialités, contre un Supabase JETABLE (jamais la production). */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `q${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["super_admin", "responsable", "accueil", "chef_atelier", "technicien", "peintre"] as const;
type Who = (typeof who)[number];

describe.skipIf(!(URL && ANON && SERVICE))("contrôle qualité", { timeout: 30_000 }, () => {
  type Client = ReturnType<typeof admin>;
  const by = {} as Record<Who, Client>;
  const ids = {} as Record<Who, string>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  const check = (w: Who, c: string, pass: boolean, data: object = {}) => by[w].rpc("quality_check", { p_case: c, p_ok: pass, ...data });
  const act = (w: Who, id: string, action: string) => by[w].rpc("task_action", { p_id: id, p_action: action, p_data: {} });
  const claim = (w: Who, c: string, manual = false) => by[w].rpc("claim_ready_email", { p_case: c, p_manual: manual });
  const vehicle = async (id: string) => ok(await admin().from("cases").select("*").eq("id", id).single());
  const status = async (id: string) =>
    ok(await by.accueil.rpc("search_cases", { p_query: (await vehicle(id)).plate, p_status: "", p_category: "", p_page: 1, p_page_size: 10 }));
  let n = 0;
  /** Véhicule fictif avec une intervention, terminée ou non. */
  async function newCase(finished = true) {
    const plate = `${run}-${++n}`.toUpperCase();
    const customer = ok(await admin().from("customers").insert({ name: "Client Fictif", email: "client@example.test" }).select("id").single()).id;
    const car = ok(await admin().from("vehicles").insert({ customer_id: customer, plate, brand: "Marque", model: "Test" }).select("id").single()).id;
    const c = ok(
      await admin().from("cases")
        .insert({ vehicle_id: car, plate, brand: "Marque", model: "Test", client_name: "Client Fictif", reception_waived_at: new Date().toISOString(), quote_validated_at: new Date().toISOString() })
        .select("id").single(),
    ).id as string;
    const t = ok(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: c, p_data: { title: "Peinture fictive", category: "Peinture", assignee_id: ids.peintre } })) as string;
    if (finished) {
      ok(await act("peintre", t, "start"));
      ok(await act("peintre", t, "finish"));
    }
    return { c, t };
  }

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

  it("travaux terminés : en attente de contrôle, aucune notification possible au client", async () => {
    const { c } = await newCase();
    expect(JSON.stringify(await status(c))).toContain("En attente de contrôle qualité");
    for (const w of ["accueil", "chef_atelier", "responsable"] as const)
      for (const manual of [false, true]) {
        if (w === "chef_atelier" && manual) continue;
        expect(ok(await claim(w, c, manual))).toMatchObject({ status: "not_ready" });
      }
    expect(ok(await admin().from("sms_logs").select("id").eq("case_id", c))).toHaveLength(0);
    const notes = ok(await admin().from("notifications").select("kind,title").eq("case_id", c).eq("kind", "controle"));
    expect(ok(await by.chef_atelier.from("notifications").select("id").eq("case_id", c).eq("kind", "controle"))).toHaveLength(1);
    expect(ok(await by.peintre.from("notifications").select("id").eq("case_id", c).eq("kind", "controle"))).toHaveLength(0);
    expect(notes.every((x) => x.title.startsWith("Contrôle qualité à faire"))).toBe(true);
    refused(await by.accueil.rpc("case_action", { p_action: "return", p_id: c, p_data: {} }), "");
    expect((await vehicle(c)).returned_at).toBeNull();
  });

  it("réservé au chef d’atelier et aux administrateurs, une fois les travaux terminés", async () => {
    const open = await newCase(false);
    refused(await check("chef_atelier", open.c, true), "doivent être terminées");
    const { c } = await newCase();
    for (const w of ["accueil", "technicien", "peintre"] as const) expect((await check(w, c, true)).error).not.toBeNull();
    expect((await createClient(URL, ANON, opts).rpc("quality_check", { p_case: c, p_ok: true })).error).not.toBeNull();
    for (const client of [by.chef_atelier, by.super_admin, admin()])
      expect((await client.from("quality_checks").insert({ case_id: c, conforming: true })).error).not.toBeNull();
    expect((await vehicle(c)).quality_checked_at).toBeNull();
    ok(await check("chef_atelier", c, true, { p_notes: "Finitions conformes" }));
    expect(await vehicle(c)).toMatchObject({ quality_checked_by: ids.chef_atelier, quality_notes: "Finitions conformes" });
    expect(JSON.stringify(await status(c))).toContain("Prêt à restituer");
    refused(await check("responsable", c, true), "déjà validé");
    // L'ancien écran (case_action) passe par la même règle
    const other = await newCase();
    ok(await by.responsable.rpc("case_action", { p_action: "quality", p_id: other.c, p_data: { notes: "" } }));
    expect(ok(await admin().from("quality_checks").select("conforming").eq("case_id", other.c))).toEqual([{ conforming: true }]);
  });

  it("un seul e-mail par dossier, même avec des demandes simultanées ou après une reprise", async () => {
    const { c, t } = await newCase();
    const twice = await Promise.all([check("chef_atelier", c, true), check("responsable", c, true)]);
    expect(twice.filter((r) => !r.error)).toHaveLength(1);
    const claims = await Promise.all(Array.from({ length: 6 }, (_, i) => claim(i % 2 ? "chef_atelier" : "responsable", c)));
    const all = claims.map((r) => ok(r) as { status: string; attempt_id?: string });
    const winner = all.filter((r) => r.status === "send");
    expect(winner).toHaveLength(1);
    ok(await admin().from("cases").update({ ready_email_status: "Envoyé", ready_email_sent_at: new Date().toISOString() }).eq("id", c).select("id"));
    ok(await check("chef_atelier", c, false, { p_notes: "Coulure sur le vernis", p_rework: { reopen: [t] } }));
    expect(ok(await claim("chef_atelier", c))).not.toMatchObject({ status: "send" });
    ok(await act("peintre", t, "start"));
    ok(await act("peintre", t, "finish"));
    ok(await check("chef_atelier", c, true));
    expect(ok(await claim("chef_atelier", c))).toMatchObject({ status: "already_sent" });
    expect(ok(await admin().from("sms_logs").select("id").eq("case_id", c))).toHaveLength(1);
  });

  it("non conforme : motif et reprise obligatoires, tout ou rien, technicien informé", async () => {
    const { c, t } = await newCase();
    refused(await check("chef_atelier", c, false, { p_notes: "", p_rework: { reopen: [t] } }), "motif");
    refused(await check("chef_atelier", c, false, { p_notes: "Coulure" }), "Choisissez une intervention");
    refused(await check("chef_atelier", c, false, { p_notes: "Coulure", p_files: [`${c}/controle/absente.jpg`], p_rework: { reopen: [t] } }), "Photo introuvable");
    const elsewhere = await newCase();
    refused(await check("chef_atelier", c, false, { p_notes: "Coulure", p_rework: { reopen: [t, elsewhere.t] } }), "Intervention introuvable");
    expect(ok(await admin().from("tasks").select("status").eq("id", t).single()).status).toBe("Terminée");

    const path = `${c}/controle/${crypto.randomUUID()}.jpg`;
    ok(await by.chef_atelier.storage.from("dossiers").upload(path, new Uint8Array([255, 216, 255, 217]), { contentType: "image/jpeg" }));
    ok(await check("chef_atelier", c, false, {
      p_notes: "Coulure sur le vernis", p_files: [path],
      p_rework: { reopen: [t], create: { title: "Polir l’aile", category: "Peinture", assignee_id: ids.peintre, planned_minutes: "45", priority: "haute" } },
    }));
    const tasks = ok(await admin().from("tasks").select("id,title,status,planned_minutes").eq("case_id", c));
    expect(tasks).toHaveLength(2);
    expect(tasks.every((x) => x.status !== "Terminée")).toBe(true);
    const log = ok(await by.accueil.from("quality_checks").select("*").eq("case_id", c).single());
    expect(log).toMatchObject({ conforming: false, notes: "Coulure sur le vernis", files: [path], actor_id: ids.chef_atelier });
    expect([...log.task_ids].sort()).toEqual(tasks.map((x) => x.id).sort());
    // Le peintre lit le motif et la photo dans chacune de ses interventions
    const seen = ok(await by.peintre.from("task_comments").select("task_id,body,files").in("task_id", tasks.map((x) => x.id)));
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ body: "Contrôle qualité non conforme : Coulure sur le vernis", files: [path] });
    expect((await vehicle(c)).quality_checked_at).toBeNull();
    expect(ok(await claim("responsable", c))).toMatchObject({ status: "not_ready" });
    expect(ok(await admin().from("sms_logs").select("id").eq("case_id", c))).toHaveLength(0);
    // Un technicien étranger au dossier ne voit pas le contrôle
    expect(ok(await by.technicien.from("quality_checks").select("id").eq("case_id", c))).toHaveLength(0);
  });

  it("restitution : état des lieux signé, ou dérogation motivée d’un administrateur", async () => {
    const { c } = await newCase();
    ok(await check("chef_atelier", c, true));
    for (const w of ["accueil", "chef_atelier", "responsable"] as const)
      refused(await by[w].rpc("case_action", { p_action: "return", p_id: c, p_data: {} }), "état des lieux de sortie signé");
    expect((await by.chef_atelier.rpc("authorize_return", { p_case: c, p_reason: "Client pressé" })).error).not.toBeNull();
    ok(await by.responsable.rpc("authorize_return", { p_case: c, p_reason: "Client pressé, véhicule récupéré sur parc" }));
    ok(await by.accueil.rpc("case_action", { p_action: "return", p_id: c, p_data: {} }));
    expect((await vehicle(c)).returned_at).not.toBeNull();
    refused(await check("chef_atelier", c, true), "restitué");
  });

  it("spécialités : gérées par l’administration, sans donner de droits, et tracées", async () => {
    const save = (w: Who, user: string, skills: string[]) => by[w].rpc("save_staff_skills", { p_user: user, p_skills: skills });
    for (const w of ["accueil", "chef_atelier", "peintre"] as const) expect((await save(w, ids.peintre, ["peinture"])).error).not.toBeNull();
    expect((await save("responsable", ids.super_admin, ["peinture"])).error).not.toBeNull();
    refused(await save("responsable", ids.peintre, ["pilotage"]), "inconnue");
    ok(await save("responsable", ids.peintre, ["peinture", "preparation", "peinture"]));
    ok(await save("responsable", ids.responsable, ["controle_qualite"]));
    ok(await save("responsable", ids.accueil, ["controle_qualite"]));
    expect(ok(await by.technicien.from("staff_skills").select("skills").eq("person_id", ids.peintre).single()).skills).toEqual(["peinture", "preparation"]);
    expect((await by.peintre.from("staff_skills").update({ skills: [] }).eq("person_id", ids.peintre)).error).not.toBeNull();
    const { c } = await newCase();
    expect((await check("accueil", c, true)).error).not.toBeNull();
    expect(ok(await by.super_admin.from("role_changes").select("action,note").eq("user_id", ids.peintre).eq("action", "specialites"))).toEqual([{ action: "specialites", note: "peinture, preparation" }]);
  });
});
