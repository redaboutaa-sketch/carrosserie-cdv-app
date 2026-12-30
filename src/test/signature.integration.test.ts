// @vitest-environment node
/** Signature électronique : droits, doublons, accord vérifié, versions, réception. Supabase JETABLE et Documenso simulé uniquement. */
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelSignature, receiveWebhook, reconcileSignatures, remindSignature, sendForSignature, syncSignature } from "@/lib/signature.server";
import { finalizeQuote } from "@/lib/quote-final.server";
import { accord, openCase, saveQuote, finalize } from "./flow";

const URL_ = process.env["SUPABASE_IT_URL"] ?? "";
const ANON = process.env["SUPABASE_IT_ANON_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_IT_SERVICE_KEY"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "Mot-de-passe-fictif-2026!";
const run = `s${Date.now().toString(36)}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const admin = () => createClient<any>(URL_, SERVICE, opts);
const EMAIL = "client.fictif@example.test";
const API = "https://documenso.test/api/v2";
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7 ${text}`);

type Fake = { code: "email" | "external" | null; auth: string[]; id: string; externalId: string; status: string; original: Uint8Array; recipients: { id: number; email: string; name: string; role: string; token: string; readStatus: string; signingStatus: string; signedAt: string | null; expiresAt: string; rejectionReason: string | null }[] };
const docs = new Map<string, Fake>();
const mails: { to: { email: string }[]; subject: string; htmlContent: string; attachment?: unknown[] }[] = [];
let down = false, mailStatus = 201, noFiles = false, noCopy = false, noCode = false, seq = 0;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

async function fakeDocumenso(path: string, init?: RequestInit): Promise<Response> {
  if (down) throw new Error("coupure");
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  if (path === "/envelope/create") {
    const form = init!.body as FormData, p = JSON.parse(String(form.get("payload"))), id = `envelope_${run}${++seq}`;
    docs.set(id, { code: null, auth: noCode ? [] : p.recipients[0].accessAuth, id, externalId: p.externalId, status: "DRAFT", original: new Uint8Array(await (form.get("files") as File).arrayBuffer()), recipients: [{ id: Date.now() + seq, email: p.recipients[0].email, name: p.recipients[0].name, role: "SIGNER", token: `jeton-${id}`, readStatus: "NOT_OPENED", signingStatus: "NOT_SIGNED", signedAt: null, expiresAt: new Date(Date.now() + p.meta.envelopeExpirationPeriod.amount * 86_400_000).toISOString(), rejectionReason: null }] });
    return json({ id });
  }
  const id = body?.envelopeId ?? path.split("/")[2]!.replace("item-", "");
  const d = docs.get(path.includes("/item/") ? path.split("/")[3]!.replace("item-", "") : id);
  if (!d) return json({ message: "Introuvable" }, 404);
  if (path === "/envelope/distribute") return (d.status = "PENDING"), json({ success: true });
  if (path === "/envelope/cancel") return d.status === "PENDING" ? ((d.status = "CANCELLED"), json({ success: true })) : json({ message: "Only pending documents can be cancelled" }, 400);
  if (noFiles && /download/.test(path)) return json({ message: "Indisponible" }, 400);
  if (path.includes("version=original")) return new Response(d.original as BodyInit);
  if (path.includes("version=signed")) return new Response(pdf(`signé /ByteRange ${d.id}`));
  if (path.includes("/certificate/")) return new Response(pdf(`certificat ${Math.random()}`));
  if (path.includes("/audit-log?")) return json({ data: [{ type: "DOCUMENT_ACCESS_AUTH_2FA_REQUESTED", createdAt: new Date().toISOString(), data: {} }, ...(d.code ? [{ type: "DOCUMENT_ACCESS_AUTH_2FA_VALIDATED", createdAt: new Date().toISOString(), data: { recipientId: d.recipients[0]!.id, recipientEmail: d.recipients[0]!.email, recipientName: "x", method: d.code } }] : [])], totalPages: 1 });
  if (path.includes("/audit-log/")) return new Response(pdf(`journal ${Math.random()}`));
  return json({ id: d.id, status: d.status, externalId: d.externalId, completedAt: null, recipients: d.recipients.map((x) => ({ ...x, authOptions: { accessAuth: d.auth, actionAuth: [] } })), envelopeItems: [{ id: `item-${d.id}` }] });
}

describe.skipIf(!(URL_ && ANON && SERVICE))("signature électronique des devis", { timeout: 40_000 }, () => {
  const by = {} as Record<"administratif" | "accueil" | "technicien", ReturnType<typeof admin>>;
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => {
    expect(r.error?.message ?? "").toBe("");
    return r.data as NonNullable<T>;
  };
  let n = 0;
  /** Finalisation réelle : contrôles, PDF et empreinte. */
  const freeze = async (id: string) => {
    const { key } = ok(await by.administratif.rpc("quote_finalization", { p_quote: id })) as { key: string };
    expect(await finalizeQuote(by.administratif, actor, id, key)).toMatchObject({ ok: true });
    return id;
  };
  let actor = "";
  const quote = async (amount = 100) => {
    const c = await openCase(`${run}-${++n}`.toUpperCase());
    const q = await saveQuote(c, [{ kind: "Main-d’œuvre", label: "Réparation fictive", qty: 1, unit_price: amount }], { customer_email: EMAIL }, by.administratif);
    return { c, q: await freeze(q) };
  };
  const q1 = async (id: string) => ok(await admin().from("quotes").select("*").eq("id", id).single());
  const req = async (quoteId: string) => ok(await admin().from("signature_requests").select("*").eq("quote_id", quoteId).order("created_at", { ascending: false }).limit(1).single());
  const send = (q: string, w: keyof typeof by = "administratif", amount = 120, email = EMAIL) => sendForSignature(by[w], { quoteId: q, email, amount });
  const sent = async () => {
    const x = await quote();
    expect(await send(x.q)).toMatchObject({ ok: true });
    const r = await req(x.q);
    return { ...x, r, d: docs.get(r.envelope_id)! };
  };
  const signs = (d: Fake) => {
    d.status = "COMPLETED";
    d.code = "email";
    Object.assign(d.recipients[0]!, { readStatus: "OPENED", signingStatus: "SIGNED", signedAt: new Date().toISOString() });
  };
  const gate = async (c: string) => ok(await by.accueil.rpc("reception_gate", { p_case: c })) as { allowed: boolean; code: string };
  const notices = async (c: string) => ok(await admin().from("notifications").select("title").eq("case_id", c)).map((x) => x.title as string).join("|");

  beforeAll(async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(API)) return fakeDocumenso(url.slice(API.length), init);
      if (url.startsWith("https://brevo.test")) return mailStatus === 201 && mails.push(JSON.parse(String(init!.body))), json({ messageId: "x" }, mailStatus);
      if (noCopy && (init?.method ?? "GET") === "GET" && url.endsWith("/devis-signe.pdf") && ok(await admin().from("signature_requests").select("status").eq("id", url.split("/").at(-2)!).single()).status === "accepte") return json({ message: "Archive indisponible" }, 503);
      if (url.includes("/__l5e/")) return new Response(null, { status: 404 });
      return real(input, init);
    });
    for (const [k, v] of Object.entries({ SUPABASE_ADMIN_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: SERVICE, BREVO_API_KEY: "fictive", BREVO_BASE_URL: "https://brevo.test", BREVO_TEST_RECIPIENT: "", DOCUMENSO_ENABLED: "true", DOCUMENSO_LIVE: "true", DOCUMENSO_API_URL: API, DOCUMENSO_API_KEY: "fictive", DOCUMENSO_WEBHOOK_SECRET: "w".repeat(40) })) vi.stubEnv(k, v);
    ok(await admin().from("company_settings").update({ legal_form: "SAS", capital: "1 €", siret: "00000000000000", vat_number: "FR00", insurance: "Fictive" }).eq("id", 1).select("id"));
    await Promise.all((["administratif", "accueil", "technicien"] as const).map(async (role) => {
      const email = `${role}-${run}@example.test`;
      const { data, error } = await admin().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: `Fictif ${role}` } });
      if (error) throw error;
      ok(await admin().from("user_roles").insert({ user_id: data.user.id, role }).select());
      if (role === "administratif") actor = data.user.id;
      by[role] = createClient(URL_, ANON, opts);
      const signed = await by[role].auth.signInWithPassword({ email, password: PASSWORD });
      if (signed.error) throw signed.error;
    }));
  }, 60_000);
  beforeEach(() => {
    down = noFiles = noCopy = noCode = false;
    mailStatus = 201;
    mails.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("envoi : e-mail avec lien, original archivé, devis « Envoyé » mais ni accepté ni réceptionnable", async () => {
    const { c, q, r } = await sent();
    expect(r).toMatchObject({ status: "envoye", quote_version: 1, signer_email: EMAIL, amount: 120 });
    // Le client signe l’octet près le PDF figé à la finalisation.
    expect(r.original_sha256).toBe((await q1(q)).final_sha256);
    expect(await q1(q)).toMatchObject({ status: "Envoyé", accepted_at: null });
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to[0]!.email).toBe(EMAIL);
    expect(mails[0]!.htmlContent).toContain("Consulter et signer mon devis");
    expect(mails[0]!.htmlContent).toContain(`https://documenso.test/sign/jeton-${r.envelope_id}`);
    docs.get(r.envelope_id)!.recipients[0]!.readStatus = "OPENED";
    expect(await syncSignature(r.id)).toBe("consulte");
    expect(await gate(c)).toMatchObject({ allowed: false, code: "devis_envoye" });
  });

  it("droits : l’accueil consulte sans envoyer, le technicien ne voit rien, aucune écriture directe", async () => {
    const { q, r } = await sent();
    const other = await quote();
    for (const w of ["accueil", "technicien"] as const) expect(await send(other.q, w)).toMatchObject({ ok: false });
    expect(ok(await by.accueil.from("signature_requests").select("id").eq("quote_id", q))).toHaveLength(1);
    expect(ok(await by.technicien.from("signature_requests").select("id"))).toHaveLength(0);
    expect((await createClient(URL_, ANON, opts).from("signature_requests").select("id")).data ?? []).toHaveLength(0);
    expect((await by.administratif.from("signature_requests").update({ status: "accepte" }).eq("id", r.id)).error).toBeTruthy();
    expect((await admin().from("signature_requests").update({ status: "accepte" }).eq("id", r.id)).error).toBeTruthy();
    for (const [fn, args] of [["signature_accept", { p_id: r.id, p_data: {} }], ["signature_sync", { p_id: r.id, p_state: "signe" }]] as const) expect((await by.administratif.rpc(fn, args)).error).toBeTruthy();
    expect(await cancelSignature(by.accueil, r.id, "Essai")).toMatchObject({ ok: false });
  });

  it("refuse les doublons, un montant ou une adresse périmés, un devis incomplet, expiré ou annulé", async () => {
    const { q } = await quote();
    expect((await send(q, "administratif", 119)).message).toContain("a changé");
    expect((await send(q, "administratif", 120, "autre@example.test")).message).toContain("a changé");
    const both = await Promise.all([send(q), send(q)]);
    expect(both.filter((x) => x.ok)).toHaveLength(1);
    expect((await send(q)).message).toContain("déjà en cours");
    expect(mails).toHaveLength(1);
    const c = await openCase(`${run}-${++n}`.toUpperCase());
    const nomail = await freeze(await saveQuote(c, undefined, {}, by.administratif));
    expect((await send(nomail, "administratif", 120, "")).message).toContain("e-mail");
    const old = ok(await admin().from("quotes").insert({ case_id: c, customer_name: "Client Fictif", customer_email: EMAIL, vat_rate: 20, lines: [{ kind: "T1", label: "x", qty: 1, unit_price: 100 }], status: "Finalisé", finalized_at: new Date().toISOString(), finalized_by: actor, final_path: "x", final_sha256: "a".repeat(64), final_slot: {}, created_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }).select("id").single()).id as string;
    expect((await send(old)).message).toContain("30 jours");
    ok(await by.administratif.rpc("quote_action", { p_action: "cancel", p_id: nomail, p_data: { reason: "Essai" } }));
    expect((await send(nomail)).message).toContain("Annulé");
  });

  it("webhook signé : pièces archivées, devis accepté, réception autorisée mais jamais faite, sans double effet", async () => {
    const { c, q, r, d } = await sent();
    signs(d);
    const event = { event: "DOCUMENT_COMPLETED", payload: { envelopeId: d.id, status: "COMPLETED", recipients: [] } };
    expect(await receiveWebhook(event)).toBe("accepted");
    expect(await receiveWebhook(event)).toBe("accepted");
    await vi.waitFor(async () => expect((await req(q)).status).toBe("accepte"), { timeout: 15_000 });
    await vi.waitFor(() => expect(mails).toHaveLength(2), { timeout: 10_000 });
    await syncSignature(r.id);
    const done = await req(q);
    for (const k of ["signed", "certificate", "audit"]) expect(done[`${k}_sha256`]).toMatch(/^[0-9a-f]{64}$/);
    expect(await q1(q)).toMatchObject({ status: "Accepté", accepted_method: "Signature", accepted_name: "Client Fictif", accepted_amount: 120, accepted_proof_path: `${c}/accord-signature-${r.id}.pdf` });
    expect(await gate(c)).toMatchObject({ allowed: true });
    expect(ok(await admin().from("cases").select("received_at,reception_origin").eq("id", c).single())).toEqual({ received_at: null, reception_origin: "" });
    expect((await notices(c)).split("signé par le client")).toHaveLength(2);
    expect(mails[1]!.attachment).toHaveLength(1);
    expect(ok(await admin().from("signature_events").select("id").eq("request_id", r.id).eq("source", "webhook"))).toHaveLength(1);
    expect((await admin().from("quotes").update({ lines: [] }).eq("id", q)).error).toBeTruthy();
  });

  it("webhook mensonger ou inconnu : l’état réel chez Documenso l’emporte", async () => {
    const { c, q, d } = await sent();
    expect(await receiveWebhook({ event: "DOCUMENT_COMPLETED", payload: { envelopeId: d.id, status: "COMPLETED" } })).toBe("accepted");
    expect(await receiveWebhook({ event: "DOCUMENT_COMPLETED", payload: { envelopeId: "envelope_inconnu" } })).toBe("ignored");
    expect(await receiveWebhook({ event: "<script>", payload: { envelopeId: d.id } })).toBe("ignored");
    await syncSignature((await req(q)).id);
    expect(await req(q)).toMatchObject({ status: "envoye" });
    expect(await gate(c)).toMatchObject({ allowed: false });
  });

  it("refus en ligne : devis refusé avec son motif, réception bloquée, événement tardif ignoré", async () => {
    const { c, q, r, d } = await sent();
    d.status = "REJECTED";
    Object.assign(d.recipients[0]!, { signingStatus: "REJECTED", rejectionReason: "Trop cher" });
    expect(await syncSignature(r.id)).toBe("refuse");
    expect(await q1(q)).toMatchObject({ status: "Refusé", closed_reason: "Trop cher" });
    expect(await gate(c)).toMatchObject({ allowed: false, code: "devis_refuse" });
    expect(await receiveWebhook({ event: "DOCUMENT_OPENED", payload: { envelopeId: d.id, status: "PENDING" } })).toBe("accepted");
    expect(await syncSignature(r.id)).toBe("refuse");
  });

  it("lien expiré, puis nouvel envoi possible ; annulation révoquée chez Documenso", async () => {
    const { q, r, d } = await sent();
    d.recipients[0]!.expiresAt = new Date(Date.now() - 1000).toISOString();
    expect(await syncSignature(r.id)).toBe("expire");
    expect(await send(q)).toMatchObject({ ok: true });
    const again = await req(q);
    expect(await cancelSignature(by.administratif, again.id, "Erreur de saisie")).toMatchObject({ ok: true });
    expect(docs.get(again.envelope_id)!.status).toBe("CANCELLED");
    expect(await req(q)).toMatchObject({ status: "annule" });
    expect(await q1(q)).toMatchObject({ status: "Envoyé" });
  });

  it("nouvelle version : l’ancien lien est révoqué ; une ancienne version signée n’autorise rien", async () => {
    const a = await sent();
    const next = ok(await by.administratif.rpc("quote_action", { p_action: "revise", p_id: a.q, p_data: { reason: "Prix modifiés" } })) as string;
    expect((await req(a.q)).status).toBe("annulation");
    expect(await syncSignature(a.r.id)).toBe("annule");
    expect(a.d.status).toBe("CANCELLED");
    expect((await send(next)).message).toContain("Finalisez le devis");
    await freeze(next);
    expect(await send(next)).toMatchObject({ ok: true });
    expect((await req(next)).quote_version).toBe(2);

    // Le client a signé juste avant la révocation.
    const b = await sent();
    signs(b.d);
    ok(await by.administratif.rpc("quote_action", { p_action: "revise", p_id: b.q, p_data: { reason: "Prix modifiés" } }));
    expect(await syncSignature(b.r.id)).toBe("a_verifier");
    expect(await req(b.q)).toMatchObject({ status: "a_verifier", signed_path: `signatures/${b.r.id}/devis-signe.pdf` });
    expect(await q1(b.q)).toMatchObject({ status: "Remplacé", accepted_at: null });
    expect(await gate(b.c)).toMatchObject({ allowed: false });
    expect(await notices(b.c)).toContain("Signature à vérifier");
  });

  it("code e-mail : exigé à l’envoi, et une signature sans code validé par e-mail ne vaut pas accord", async () => {
    const { q } = await quote();
    noCode = true;
    expect((await send(q)).message).toContain("code de vérification");
    expect(mails).toHaveLength(0);
    noCode = false;
    for (const code of [null, "external"] as const) {
      const { c, q, r, d } = await sent();
      signs(d);
      d.code = code;
      expect(await syncSignature(r.id)).toBe("a_verifier");
      expect((await req(q)).error).toContain("code de vérification");
      expect(await q1(q)).toMatchObject({ status: "Envoyé", accepted_at: null });
      expect(await gate(c)).toMatchObject({ allowed: false });
    }
    const fine = await sent();
    signs(fine.d);
    expect(await syncSignature(fine.r.id)).toBe("accepte");
    expect((await req(fine.q)).verified_at).toBeTruthy();
  });

  it("mode test : seules les adresses autorisées reçoivent une demande ; le PDF par e-mail ne double pas la signature", async () => {
    const { q } = await quote();
    vi.stubEnv("DOCUMENSO_LIVE", "");
    expect((await send(q)).message).toContain("Mode test");
    vi.stubEnv("DOCUMENSO_TEST_RECIPIENTS", ` ${EMAIL.toUpperCase()} , autre@example.test`);
    expect(await send(q)).toMatchObject({ ok: true });
    vi.stubEnv("DOCUMENSO_LIVE", "true");
    expect((await by.administratif.rpc("claim_quote_send", { p_quote: q })).error?.message).toContain("en cours de signature");
    expect(mails).toHaveLength(1);
  });

  it("brouillon jamais envoyé en signature, relecture périmée refusée, PDF altéré bloqué", async () => {
    const c = await openCase(`${run}-${++n}`.toUpperCase());
    const q = await saveQuote(c, undefined, { customer_email: EMAIL }, by.administratif);
    expect((await send(q)).message).toContain("Finalisez le devis");
    expect(await finalizeQuote(by.administratif, actor, q, "0".repeat(32))).toMatchObject({ ok: false });
    expect(await finalizeQuote(by.accueil, actor, q, "0".repeat(32))).toMatchObject({ ok: false });
    expect(await q1(q)).toMatchObject({ status: "Brouillon", final_path: "" });
    // Empreinte sans rapport avec le fichier archivé : rien ne part.
    await finalize(q);
    expect((await send(q)).message).toContain("empreinte");
    expect(mails).toHaveLength(0);
  });

  it("autre signataire, original modifié ou document d’une autre demande : accord non retenu", async () => {
    const cases: ((d: Fake) => void)[] = [(d) => (d.recipients[0]!.email = "intrus@example.test"), (d) => (d.original = pdf("autre")), (d) => (d.externalId = crypto.randomUUID())];
    for (const alter of cases) {
      const { c, q, r, d } = await sent();
      signs(d);
      alter(d);
      expect(await syncSignature(r.id)).toBe("a_verifier");
      expect(await q1(q)).toMatchObject({ status: "Envoyé", accepted_at: null });
      expect(await gate(c)).toMatchObject({ allowed: false });
    }
  });

  it("archivage impossible : état intermédiaire, réception bloquée, puis reprise par le contrôle périodique", async () => {
    const { c, q, r, d } = await sent();
    signs(d);
    noFiles = true;
    await expect(syncSignature(r.id)).rejects.toThrow();
    expect(await req(q)).toMatchObject({ status: "signe" });
    expect((await req(q)).error).not.toBe("");
    expect(await gate(c)).toMatchObject({ allowed: false });
    noFiles = false;
    await reconcileSignatures(200);
    expect(await req(q)).toMatchObject({ status: "accepte", error: "" });
    expect(await gate(c)).toMatchObject({ allowed: true });
  });

  it("copie signée : archive illisible au moment de l’envoi, l’accord tient et la copie part au contrôle suivant, une seule fois", async () => {
    const { q, r, d } = await sent();
    signs(d);
    noCopy = true;
    expect(await syncSignature(r.id)).toBe("accepte");
    expect(await req(q)).toMatchObject({ status: "accepte", copy_sent_at: null });
    expect((await req(q)).error).toContain("Copie signée à renvoyer");
    expect(mails).toHaveLength(1);
    noCopy = false;
    await reconcileSignatures(200);
    await syncSignature(r.id);
    expect(mails).toHaveLength(2);
    expect(await req(q)).toMatchObject({ status: "accepte", error: "" });
  });

  it("Documenso ou Brevo en panne : rien n’est envoyé ni ouvert, et l’envoi peut être refait", async () => {
    const { q } = await quote();
    down = true;
    expect(await send(q)).toMatchObject({ ok: false });
    expect(await req(q)).toMatchObject({ status: "erreur" });
    expect(await q1(q)).toMatchObject({ status: "Finalisé" });
    down = false;
    mailStatus = 400;
    expect((await send(q)).message).toContain("Brevo");
    const failed = await req(q);
    expect(failed).toMatchObject({ status: "erreur" });
    expect(docs.get(failed.envelope_id)!.status).toBe("CANCELLED");
    mailStatus = 201;
    expect(await send(q)).toMatchObject({ ok: true });
  });

  it("accord enregistré autrement : la demande en ligne est révoquée ; relance limitée à une par heure", async () => {
    const { c, q, r, d } = await sent();
    expect((await remindSignature(by.administratif, r.id)).message).toContain("moins d’une heure");
    ok(await by.administratif.rpc("quote_action", { p_action: "accept", p_id: q, p_data: await accord(c) }));
    await syncSignature(r.id);
    expect(d.status).toBe("CANCELLED");
    expect(await q1(q)).toMatchObject({ status: "Accepté" });
  });

  it("compteurs et filtre de la liste", async () => {
    const { q } = await sent();
    const counts = ok(await by.accueil.rpc("signature_counts")) as Record<string, number>;
    expect(counts["en_attente"]).toBeGreaterThan(0);
    expect(counts["signes"]).toBeGreaterThan(0);
    const rows = ok(await by.accueil.from("quotes").select("id,signature_state").in("signature_state", ["envoye"]).eq("id", q));
    expect(rows).toEqual([{ id: q, signature_state: "envoye" }]);
    expect((await by.technicien.rpc("signature_counts")).error).toBeTruthy();
  });
});
