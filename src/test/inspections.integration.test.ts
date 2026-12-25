/** États des lieux contre un Supabase JETABLE (jamais la production) : droits, verrouillage, versions, fichiers privés. */
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/workshop";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `e${Date.now().toString(36)}`;
const admin = () => createClient(URL, SERVICE, opts);
const BUCKET = "etats-des-lieux";
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const jpeg = { contentType: "image/jpeg" };
const signer = (name: string) => ({
  name,
  consent: true,
  image: `data:image/png;base64,${"A".repeat(400)}`,
});
const full = {
  at: "2026-12-25T08:00:00Z",
  mileage: 1000,
  energy: "carburant",
  level: 50,
  reason: "Choc",
  keys: 2,
  damages: [{ id: "d1", view: "gauche", x: 0.2, y: 0.5, type: "rayure", note: "" }],
};

describe.skipIf(!(URL && ANON && SERVICE))("états des lieux", { timeout: 30_000 }, () => {
  type Client = ReturnType<typeof admin>;
  const by = {} as Record<Role, Client>;
  const ids = {} as Record<Role, string>;
  const roles: Role[] = [
    "super_admin",
    "responsable",
    "accueil",
    "chef_atelier",
    "technicien",
    "carrossier",
    "peintre",
  ];
  let caseId = "",
    taskId = "",
    reception = "",
    photo = "",
    path = "";

  const row = async (id: string) =>
    (await by.accueil.from("inspections").select("*").eq("id", id).single()).data!;
  const save = async (id: string, data: object, c: Client = by.accueil) =>
    c.rpc("save_inspection", { p_id: id, p_revision: (await row(id)).revision, p_data: data });
  const photosOf = async (id: string) =>
    (
      (await by.accueil.from("inspection_photos").select("id").eq("inspection_id", id)).data ?? []
    ).map((p) => p.id);
  const sign = async (
    id: string,
    client: object | null = signer("Client Fictif"),
    staff: object | null = signer("Accueil Fictif"),
  ) =>
    by.accueil.rpc("sign_inspection", {
      p_id: id,
      p_revision: (await row(id)).revision,
      p_photos: await photosOf(id),
      p_client: client,
      p_staff: staff,
    });
  const refused = (r: { error: { message: string } | null }, text: string) =>
    expect(r.error?.message ?? "accepté").toContain(text);

  beforeAll(async () => {
    await Promise.all(
      roles.map(async (role) => {
        const email = `${role}-${run}@example.test`;
        const { data, error } = await admin().auth.admin.createUser({
          email,
          password: PASSWORD,
          email_confirm: true,
          user_metadata: { display_name: `Fictif ${role}` },
        });
        if (error) throw error;
        const granted = await admin().from("user_roles").insert({ user_id: data.user.id, role });
        if (granted.error) throw granted.error;
        by[role] = createClient(URL, ANON, opts);
        ids[role] = data.user.id;
        const signed = await by[role].auth.signInWithPassword({ email, password: PASSWORD });
        if (signed.error) throw signed.error;
      }),
    );
    const c = await admin()
      .from("cases")
      .insert({
        plate: "ED-001-LX",
        brand: "Marque",
        model: "A",
        client_name: "Client Fictif",
        mileage: 900,
        quote_validated_at: new Date().toISOString(),
      })
      .select("id,number")
      .single();
    if (c.error) throw c.error;
    caseId = c.data.id;
    expect(c.data.number).toBeGreaterThan(0);
    const t = await admin()
      .from("tasks")
      .insert({
        case_id: caseId,
        title: "Peinture fictive",
        category: "Peinture",
        assignee_id: ids.peintre,
      })
      .select("id")
      .single();
    if (t.error) throw t.error;
    taskId = t.data.id;
  }, 60_000);

  it("création réservée à l’accueil et à l’encadrement ; un seul brouillon par dossier", async () => {
    const got = await Promise.all(
      roles.map(
        async (r) =>
          [
            r,
            (await by[r].rpc("start_inspection", { p_case: caseId, p_kind: "reception" })).data,
          ] as const,
      ),
    );
    const allowed = got.filter(([, id]) => id);
    expect(allowed.map(([r]) => r)).toEqual([
      "super_admin",
      "responsable",
      "accueil",
      "chef_atelier",
    ]);
    expect(new Set(allowed.map(([, id]) => id)).size).toBe(1);
    reception = allowed[0]![1]!;
    expect(
      (
        await createClient(URL, ANON, opts).rpc("start_inspection", {
          p_case: caseId,
          p_kind: "reception",
        })
      ).error,
    ).not.toBeNull();
    expect((await by.peintre.from("inspections").select("id")).data).toEqual([]);
    refused(
      await by.accueil.rpc("start_inspection", { p_case: caseId, p_kind: "restitution" }),
      "réception",
    );
  });

  it("aucune écriture directe, même avec la clé serveur", async () => {
    for (const c of [by.super_admin, by.accueil, admin()]) {
      expect(
        (await c.from("inspections").update({ data: {} }).eq("id", reception)).error,
      ).not.toBeNull();
      expect(
        (await c.from("inspection_events").delete().eq("case_id", caseId)).error,
      ).not.toBeNull();
      expect(
        (await c.from("inspection_signatures").insert({ inspection_id: reception })).error,
      ).not.toBeNull();
    }
    expect(
      (
        await by.super_admin.rpc("attach_inspection_pdf", {
          p_id: reception,
          p_path: "x",
          p_sha256: "x",
          p_size: 1,
          p_actor: ids.super_admin,
        })
      ).error,
    ).not.toBeNull();
    expect(
      (await by.super_admin.rpc("inspection_digest", { p_id: reception })).error,
    ).not.toBeNull();
  });

  it("deux appareils : la seconde sauvegarde périmée est refusée", async () => {
    const { revision } = await row(reception);
    expect(
      (
        await by.accueil.rpc("save_inspection", {
          p_id: reception,
          p_revision: revision,
          p_data: full,
        })
      ).data,
    ).toBe(revision + 1);
    refused(
      await by.chef_atelier.rpc("save_inspection", {
        p_id: reception,
        p_revision: revision,
        p_data: {},
      }),
      "autre appareil",
    );
    expect(
      (
        await by.technicien.rpc("save_inspection", {
          p_id: reception,
          p_revision: revision + 1,
          p_data: {},
        })
      ).error,
    ).not.toBeNull();
  });

  it("photos : dépôt réservé au brouillon, invisibles des techniciens", async () => {
    path = `${caseId}/${reception}/${crypto.randomUUID()}.jpg`;
    expect((await by.technicien.storage.from(BUCKET).upload(path, JPG, jpeg)).error).not.toBeNull();
    expect(
      (await by.accueil.storage.from(BUCKET).upload(`${caseId}/ailleurs/x.jpg`, JPG, jpeg)).error,
    ).not.toBeNull();
    expect((await by.accueil.storage.from(BUCKET).upload(path, JPG, jpeg)).error).toBeNull();
    const added = await by.accueil.rpc("add_inspection_photo", {
      p_id: reception,
      p_slot: "avant",
      p_path: path,
    });
    expect(added.error).toBeNull();
    photo = added.data;
    expect((await by.technicien.storage.from(BUCKET).download(path)).error).not.toBeNull();
    expect(
      (await createClient(URL, ANON, opts).storage.from(BUCKET).download(path)).error,
    ).not.toBeNull();
    expect((await fetch(`${URL}/storage/v1/object/public/${BUCKET}/${path}`)).ok).toBe(false);
  });

  it("signature refusée si la fiche est incomplète, périmée ou sans consentement", async () => {
    await save(reception, { ...full, keys: null });
    refused(await sign(reception), "clés");
    await save(reception, full);
    refused(await sign(reception, null), "client est obligatoire");
    refused(await sign(reception, signer("Client Fictif"), null), "réceptionnaire est obligatoire");
    refused(await sign(reception, { ...signer("Client Fictif"), consent: false }), "mention");
    refused(
      await by.accueil.rpc("sign_inspection", {
        p_id: reception,
        p_revision: (await row(reception)).revision,
        p_photos: [],
        p_client: signer("AA"),
        p_staff: signer("BB"),
      }),
      "a changé",
    );
    expect((await row(reception)).status).toBe("brouillon");
  });

  it("signée : contenu, photos et fichiers sont verrouillés, l’empreinte est valide", async () => {
    expect((await sign(reception)).error).toBeNull();
    const r = await row(reception);
    expect(r).toMatchObject({ status: "signe", data: full });
    expect(r.content_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await by.accueil.rpc("check_inspection", { p_id: reception })).data).toBe(true);
    refused(await save(reception, {}), "signée");
    refused(await by.super_admin.rpc("remove_inspection_photo", { p_photo: photo }), "signée");
    refused(await by.super_admin.rpc("discard_inspection", { p_id: reception }), "signée");
    await by.super_admin.storage.from(BUCKET).remove([path]);
    expect((await by.accueil.storage.from(BUCKET).download(path)).error).toBeNull();
    expect(
      (await by.accueil.storage.from(BUCKET).upload(path, JPG, { ...jpeg, upsert: true })).error,
    ).not.toBeNull();
    const s = (
      await by.accueil
        .from("inspection_signatures")
        .select("party,name,consent_text,signed_at")
        .eq("inspection_id", reception)
        .order("party")
    ).data!;
    expect(s.map((x) => x.party)).toEqual(["client", "receptionnaire"]);
    expect(s[0]!.consent_text).toMatch(/^Je reconnais avoir pris connaissance de l’état apparent/);
    expect(
      (await admin().from("cases").select("mileage").eq("id", caseId).single()).data?.mileage,
    ).toBe(1000);
  });

  it("PDF : déposé une seule fois par le serveur ; e-mail protégé du double envoi", async () => {
    refused(
      await by.accueil.rpc("claim_inspection_email", {
        p_id: reception,
        p_recipient: "a@example.test",
      }),
      "pas encore disponible",
    );
    const args = {
      p_id: reception,
      p_path: `${caseId}/${reception}/abc.pdf`,
      p_sha256: "a".repeat(64),
      p_size: 10,
      p_actor: ids.accueil,
    };
    expect((await admin().rpc("attach_inspection_pdf", args)).data).toBe(true);
    expect(
      (await admin().rpc("attach_inspection_pdf", { ...args, p_sha256: "b".repeat(64) })).data,
    ).toBe(false);
    expect((await row(reception)).pdf_sha256).toBe("a".repeat(64));
    refused(
      await by.accueil.rpc("claim_inspection_email", {
        p_id: reception,
        p_recipient: "a@example.test, b@example.test",
      }),
      "invalide",
    );
    const mail = await by.accueil.rpc("claim_inspection_email", {
      p_id: reception,
      p_recipient: "a@example.test",
    });
    expect(mail.error).toBeNull();
    refused(
      await by.accueil.rpc("claim_inspection_email", {
        p_id: reception,
        p_recipient: "a@example.test",
      }),
      "déjà",
    );
    expect(
      (
        await by.chef_atelier.rpc("finish_inspection_email", {
          p_email: mail.data,
          p_status: "Envoyé",
        })
      ).error,
    ).not.toBeNull();
    expect(
      (await by.accueil.rpc("finish_inspection_email", { p_email: mail.data, p_status: "Envoyé" }))
        .error,
    ).toBeNull();
  });

  it("correction : nouvelle version tracée, original conservé à l’identique", async () => {
    const before = await row(reception);
    refused(await by.accueil.rpc("revise_inspection", { p_id: reception, p_reason: " " }), "motif");
    const v2 = (
      await by.accueil.rpc("revise_inspection", {
        p_id: reception,
        p_reason: "Kilométrage mal relevé",
      })
    ).data;
    refused(
      await by.accueil.rpc("revise_inspection", { p_id: reception, p_reason: "Encore une fois" }),
      "déjà en cours",
    );
    expect((await row(reception)).status).toBe("signe");
    await save(v2, { ...full, mileage: 1010 });
    expect((await sign(v2, null)).error).toBeNull();
    expect(await row(reception)).toEqual({ ...before, status: "remplace" });
    expect(await row(v2)).toMatchObject({
      version: 2,
      previous_id: reception,
      correction_reason: "Kilométrage mal relevé",
      status: "signe",
    });
    expect((await by.accueil.rpc("check_inspection", { p_id: reception })).data).toBe(true);
    refused(
      await by.accueil.rpc("revise_inspection", { p_id: reception, p_reason: "Ancienne version" }),
      "en vigueur",
    );
    reception = v2;
  });

  it("restitution : mêmes blocages que l’atelier, fiche d’entrée intacte, dossier restitué", async () => {
    const entry = await row(reception);
    const id = (await by.accueil.rpc("start_inspection", { p_case: caseId, p_kind: "restitution" }))
      .data;
    const checklist = (
      await by.accueil
        .from("inspection_checklist")
        .select("id,label,scope")
        .eq("active", true)
        .in("scope", ["toutes", "carrosserie"])
    ).data!;
    const data = {
      at: "2026-12-26T08:00:00Z",
      mileage: 1020,
      energy: "carburant",
      level: 40,
      scopes: ["carrosserie"],
      outcomes: { d1: { status: "repare", note: "" } },
      checks: checklist.map((c) => ({ ...c, result: "conforme", note: "" })),
      decision: "avec_reserve",
      reserve: "Réserve fictive",
      damages: [],
    };
    const attempts: [object, string][] = [
      [{ mileage: 1005 }, "inférieur"],
      [{ outcomes: {} }, "chaque dommage"],
      [{ checks: data.checks.slice(1) }, "contrôle qualité"],
      [
        { checks: data.checks.map((c, i) => (i ? c : { ...c, result: "non_conforme" })) },
        "non conforme",
      ],
      [{ decision: "" }, "réserve"],
      [{ reserve: "" }, "Décrivez"],
    ];
    for (const [patch, message] of attempts) {
      expect((await save(id, { ...data, ...patch })).error).toBeNull();
      refused(await sign(id), message);
    }
    await save(id, data);
    expect((await sign(id)).error).not.toBeNull();
    expect(
      (await admin().from("tasks").update({ status: "Terminée" }).eq("id", taskId)).error,
    ).toBeNull();
    expect((await sign(id)).error).not.toBeNull();
    expect(
      (await by.accueil.rpc("case_action", { p_action: "quality", p_id: caseId })).error,
    ).not.toBeNull();
    expect(
      (
        await by.responsable.rpc("case_action", {
          p_action: "quality",
          p_id: caseId,
          p_data: { notes: "" },
        })
      ).error,
    ).toBeNull();
    refused(await sign(id), "Facturation à régulariser");
    expect((await by.responsable.rpc("confirm_billing", { p_case: caseId, p_reason: "Facture fictive envoyée ensuite" })).error).toBeNull();
    expect((await sign(id, null)).error?.message).toContain("client est obligatoire");
    expect(
      (await admin().from("cases").select("returned_at").eq("id", caseId).single()).data
        ?.returned_at,
    ).toBeNull();
    expect((await sign(id)).error).toBeNull();
    expect(
      (await admin().from("cases").select("returned_at").eq("id", caseId).single()).data
        ?.returned_at,
    ).not.toBeNull();
    expect(await row(reception)).toEqual(entry);
    expect((await row(id)).snapshot.tasks[0]).toMatchObject({
      title: "Peinture fictive",
      status: "Terminée",
    });
    refused(
      await by.accueil.rpc("inspection_context", { p_case: crypto.randomUUID() }),
      "introuvable",
    );
    const log = (
      await by.accueil.from("inspection_events").select("action").eq("case_id", caseId).order("id")
    ).data!.map((e) => e.action);
    expect(log).toEqual([
      "creation",
      "signature",
      "pdf",
      "email",
      "correction",
      "signature",
      "creation",
      "signature",
    ]);
  });

  it("checklist : modifiable par l’administration seulement", async () => {
    const items = (
      await by.accueil
        .from("inspection_checklist")
        .select("id,label,scope")
        .eq("active", true)
        .order("position")
    ).data!;
    for (const r of ["accueil", "chef_atelier", "technicien"] as Role[])
      expect(
        (await by[r].rpc("save_inspection_checklist", { p_items: items })).error,
      ).not.toBeNull();
    expect(
      (
        await by.responsable.rpc("save_inspection_checklist", {
          p_items: [...items, { id: "", label: "Point fictif", scope: "toutes" }],
        })
      ).error,
    ).toBeNull();
    expect(
      (await by.accueil.from("inspection_checklist").select("id").eq("active", true)).data,
    ).toHaveLength(items.length + 1);
    expect(
      (await by.responsable.rpc("save_inspection_checklist", { p_items: items })).error,
    ).toBeNull();
  });
});
