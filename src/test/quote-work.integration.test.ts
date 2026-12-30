/** Du devis aux interventions, pièces hors catalogue, reprise après réception. Supabase JETABLE uniquement. */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";
import { accord, complete, finalize, fullVehicle, person, receive } from "./flow";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `f${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const who = ["accueil", "administratif", "chef_atelier", "technicien"] as const;
type Who = (typeof who)[number];

describe.skipIf(!(URL && ANON && SERVICE))("devis, interventions et pièces", { timeout: 30_000 }, () => {
  const by = {} as Record<Who, ReturnType<typeof admin>>;
  const ids = {} as Record<Who, string>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  const refused = (r: { error: { message: string } | null }, text: string) => expect(r.error?.message ?? "accepté").toContain(text);
  let n = 0;
  const plate = () => `${run}-${++n}`.toUpperCase();
  const lines = [
    { kind: "T1", label: "Débosseler l’aile avant", qty: 2.5, unit_price: 321 },
    { kind: "Peinture", label: "Peindre l’aile avant", qty: 3, unit_price: 321 },
    { kind: "Pièce", label: "Aile avant", qty: 1, unit_price: 321 },
    { kind: "Ingrédients", label: "Produits", qty: 1, unit_price: 321 },
  ];
  /** Dossier transmis, devis accepté. */
  async function dossier(accept = true) {
    const p = plate();
    const c = ok(await by.accueil.rpc("receive_vehicle", { p_data: { plate: p, vehicle: fullVehicle, customer: person(p), reason: "Choc fictif", mileage: "1200" } })) as string;
    await complete(c);
    const q = ok(await by.administratif.rpc("quote_action", { p_action: "save", p_id: null, p_data: { case_id: c, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines } })) as string;
    if (accept) {
      ok(await by.administratif.rpc("quote_action", { p_action: "accept", p_id: await finalize(q), p_data: await accord(c) }));
      await receive(c);
    }
    return { c, q };
  }
  const plan = (w: Who, c: string, items: object[]) => by[w].rpc("plan_quote_work", { p_case: c, p_items: items as never });
  const task = async (id: string) => ok(await admin().from("tasks").select("*").eq("id", id).single());
  async function work(c: string, extra: object = {}) {
    return ok(await by.chef_atelier.rpc("save_task", { p_id: null, p_case: c, p_data: { title: "Peindre", category: "Peinture", assignee_id: ids.technicien, ...extra } })) as string;
  }
  const ask = async (t: string, designation: string, blocking = true, part_id = "") =>
    ok(await by.technicien.rpc("save_part_request", { p_data: { task_id: t, designation, quantity: 1, blocking, part_id } })) as string;
  /** Validée, associée à une nouvelle référence, commandée puis reçue. */
  async function receivePart(r: string, quantity = 1) {
    ok(await by.accueil.rpc("part_request_action", { p_id: r, p_action: "validate", p_data: {} }));
    const part = ok(await by.accueil.rpc("link_part_request", { p_id: r, p_data: { sku: `S-${plate()}`, supplier_name: "Fournisseur fictif", purchase_price: 10 } })) as string;
    const { supplier_id } = ok(await admin().from("parts").select("supplier_id").eq("id", part).single());
    const o = ok(await by.accueil.rpc("create_purchase_order", { p_data: { supplier_id, expected_date: "2030-02-01", lines: [{ request_id: r, part_id: part, description: "Pièce", quantity: 1, unit_price: 10, sale_price: 20 }] } })) as string;
    ok(await by.accueil.rpc("update_purchase_order", { p_id: o, p_data: { status: "Commandée" } }));
    const l = ok(await admin().from("purchase_order_lines").select("id").eq("order_id", o).single());
    const arrive = (qty: number) => by.accueil.rpc("receive_order_line", { p_id: l.id, p_data: { quantity: qty, actual_unit_price: 10, reference_checked: true, quantity_checked: true, conforming: true, operation_key: `${run}-${Math.random()}` } });
    ok(await arrive(quantity));
    return arrive;
  }
  const notes = async (t: string) => ok(await admin().from("notifications").select("title,recipient_id").eq("task_id", t)) as { title: string; recipient_id: string }[];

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

  it("lignes du devis accepté : sans prix, travaux distingués, durée estimée", async () => {
    const draft = await dossier(false);
    expect(ok(await by.chef_atelier.rpc("quote_work", { p_case: draft.c }))).toEqual([]);
    const { c, q } = await dossier();
    const list = ok(await by.chef_atelier.rpc("quote_work", { p_case: c })) as Record<string, unknown>[];
    expect(list.map((l) => [l["line"], l["type"], l["minutes"]])).toEqual([[0, "travail", 150], [1, "travail", 180], [2, "piece", null], [3, "autre", null]]);
    expect(JSON.stringify(list)).not.toContain("321");
    expect(list[0]).toMatchObject({ quote_id: q, task_id: null });
    refused(await by.technicien.rpc("quote_work", { p_case: c }), "Réservé");
  });

  it("création confirmée par l’encadrement : regroupement, ordre, sans doublon, tout ou rien", async () => {
    const { c, q } = await dossier();
    const l = (line: number) => ({ quote_id: q, line });
    const items = [
      { title: "Tôlerie", category: "Débosselage", planned_minutes: 150, lines: [l(0)] },
      { title: "Peinture", category: "Peinture", planned_minutes: 180, assignee_id: ids.technicien, after: 1, lines: [l(1)] },
    ];
    for (const w of ["accueil", "administratif", "technicien"] as const) refused(await plan(w, c, items), "réservée");
    refused(await plan("chef_atelier", c, [items[0]!, { ...items[1]!, lines: [l(0)] }]), "déjà prévue");
    refused(await plan("chef_atelier", c, [{ ...items[0]!, lines: [l(2)] }]), "n’est pas un travail");
    refused(await plan("chef_atelier", c, [{ ...items[0]!, lines: [l(9)] }]), "n’est pas un travail");
    refused(await plan("chef_atelier", (await dossier()).c, items), "n’est pas un travail");
    expect(ok(await admin().from("tasks").select("id").eq("case_id", c))).toHaveLength(0);
    expect(ok(await plan("chef_atelier", c, items))).toBe(2);
    refused(await plan("chef_atelier", c, items), "déjà prévue");
    const made = ok(await admin().from("tasks").select("id,title,assignee_id,planned_minutes,status,timer_started_at").eq("case_id", c).order("title", { ascending: false }));
    expect(made).toMatchObject([{ title: "Tôlerie", assignee_id: null, planned_minutes: 150 }, { title: "Peinture", assignee_id: ids.technicien, status: "À faire", timer_started_at: null }]);
    expect(ok(await admin().from("task_dependencies").select("depends_on").eq("task_id", made[1]!.id))).toEqual([{ depends_on: made[0]!.id }]);
  });

  it("deux créations simultanées : une seule aboutit", async () => {
    const { c, q } = await dossier();
    const item = [{ title: "Tôlerie", category: "Débosselage", lines: [{ quote_id: q, line: 0 }] }];
    const r = await Promise.all([plan("chef_atelier", c, item), plan("chef_atelier", c, item)]);
    expect(r.filter((x) => !x.error)).toHaveLength(1);
    expect(ok(await admin().from("tasks").select("id").eq("case_id", c))).toHaveLength(1);
  });

  it("une ligne peut être rattachée à une intervention existante du même dossier", async () => {
    const { c, q } = await dossier(), other = await work((await dossier()).c), own = await work(c);
    refused(await plan("chef_atelier", c, [{ task_id: other, lines: [{ quote_id: q, line: 1 }] }]), "introuvable");
    expect(ok(await plan("chef_atelier", c, [{ task_id: own, lines: [{ quote_id: q, line: 1 }] }]))).toBe(0);
    expect((ok(await by.accueil.rpc("quote_work", { p_case: c })) as { task_id: string }[])[1]!.task_id).toBe(own);
  });

  it("pièce bloquante reçue : prête à reprendre, technicien prévenu, chronomètre arrêté", async () => {
    const t = await work((await dossier()).c);
    ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "start" }));
    const r = await ask(t, "Phare"), second = await ask(t, "Clip");
    expect(await task(t)).toMatchObject({ status: "En attente de pièces", timer_started_at: null, part: "Clip" });
    await receivePart(second);
    expect(await task(t)).toMatchObject({ status: "En attente de pièces", part: "Phare", ready_at: null });
    await receivePart(r);
    const after = await task(t);
    expect(after).toMatchObject({ status: "À faire", part: "", block_reason: "", timer_started_at: null });
    expect(after.ready_at).not.toBeNull();
    const told = (await notes(t)).filter((x) => x.title.startsWith("Pièces reçues, prête"));
    expect(told).toEqual([expect.objectContaining({ recipient_id: ids.technicien })]);
    ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "start" }));
    expect((await task(t)).ready_at).toBeNull();
    ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "pause" }));
  });

  it("un autre motif de blocage est conservé ; une attente déclarée à la main reste à vérifier", async () => {
    const { c } = await dossier(), t = await work(c), manual = await work(c);
    ok(await by.technicien.rpc("task_action", { p_id: t, p_action: "block", p_data: { reason: "Accord expert attendu" } }));
    await receivePart(await ask(t, "Phare"));
    expect(await task(t)).toMatchObject({ status: "Bloquée", block_reason: "Accord expert attendu", ready_at: null });
    ok(await by.technicien.rpc("task_action", { p_id: manual, p_action: "block", p_data: { reason: "Pare-chocs", parts: "true" } }));
    await receivePart(await ask(manual, "Clip"));
    expect(await task(manual)).toMatchObject({ status: "En attente de pièces", part: "Pare-chocs" });
    expect((await notes(manual)).some((x) => x.title.startsWith("Pièce arrivée, à vérifier"))).toBe(true);
  });

  it("réception partielle, pièce non bloquante ou refusée : rien n’est débloqué", async () => {
    const t = await work((await dossier()).c);
    const r = await ask(t, "Phare");
    await receivePart(await ask(t, "Agrafe", false));
    const arrive = await receivePart(r, 0.5);
    expect((await task(t)).status).toBe("En attente de pièces");
    ok(await arrive(0.5));
    expect((await task(t)).status).toBe("À faire");
    const alone = await work((await dossier()).c);
    ok(await by.accueil.rpc("part_request_action", { p_id: await ask(alone, "Joint"), p_action: "refuse", p_data: {} }));
    expect((await task(alone)).status).toBe("En attente de pièces");
  });

  it("référence associée une seule fois ; livraison prévue lisible sans prix", async () => {
    const { c } = await dossier(), t = await work(c), r = await ask(t, "Optique");
    refused(await by.technicien.rpc("link_part_request", { p_id: r, p_data: { sku: "X", supplier_name: "Y" } }), "Réservé");
    refused(await by.chef_atelier.rpc("link_part_request", { p_id: r, p_data: { sku: "X", supplier_name: "Y" } }), "Réservé");
    refused(await by.accueil.rpc("link_part_request", { p_id: r, p_data: { sku: "X" } }), "fournisseur");
    await receivePart(r);
    refused(await by.accueil.rpc("link_part_request", { p_id: r, p_data: { sku: "X", supplier_name: "Y" } }), "déjà");
    const seen = ok(await by.technicien.rpc("case_part_deliveries", { p_case: c })) as Record<string, object>;
    expect(seen).toEqual({ [r]: { expected: "2030-02-01", received: 1 } });
    expect(ok(await by.technicien.rpc("case_part_deliveries", { p_case: (await dossier()).c }))).toEqual({});
  });
});
