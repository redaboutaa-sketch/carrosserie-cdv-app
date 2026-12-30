import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documensoClient, documensoConfig, recipientAllowed, sameSecret, type DocumensoConfig } from "@/lib/documenso.server";
import { createDocument, type DocumentData, type SignatureSlot } from "@/lib/quote-pdf";
import { signatureActive, signatureLabels } from "@/lib/signature";

const secret = "s".repeat(40);
const config: DocumensoConfig = { apiUrl: "https://signature.test/api/v2", apiKey: "cle-fictive", webhookSecret: secret, syncSecret: secret, live: false, testRecipients: ["essai@example.test"] };
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const slot: SignatureSlot = { page: 1, signature: { positionX: 8, positionY: 60, width: 20, height: 4 }, date: { positionX: 31, positionY: 60, width: 13, height: 4 } };
const input = { externalId: "demande-1", title: "Devis D-1", fileName: "Devis-D-1.pdf", pdf: new Uint8Array([37, 80, 68, 70, 45]), signer: { name: "Client Fictif", email: "client@example.test" }, slot, days: 12 };

afterEach(() => void vi.unstubAllEnvs());

describe("adaptateur Documenso", () => {
  it("reste désactivé sans activation explicite, clé ou secret suffisant", () => {
    vi.stubEnv("DOCUMENSO_API_URL", "https://signature.test/api/v2/");
    vi.stubEnv("DOCUMENSO_API_KEY", "cle");
    vi.stubEnv("DOCUMENSO_WEBHOOK_SECRET", secret);
    vi.stubEnv("DOCUMENSO_ENABLED", "");
    expect(documensoConfig()).toBeNull();
    vi.stubEnv("DOCUMENSO_ENABLED", "true");
    expect(documensoConfig()).toMatchObject({ apiUrl: "https://signature.test/api/v2", live: false, testRecipients: [] });
    vi.stubEnv("DOCUMENSO_WEBHOOK_SECRET", "court");
    expect(documensoConfig()).toBeNull();
  });

  it("compare les secrets sans accepter le vide", () => {
    expect(sameSecret(secret, secret)).toBe(true);
    expect(sameSecret(`${secret}x`, secret)).toBe(false);
    expect(sameSecret(null, secret)).toBe(false);
    expect(sameSecret("", "")).toBe(false);
  });

  it("crée un document à un seul signataire, sans e-mail de Documenso, avec expiration", async () => {
    const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) => reply(200, { id: "envelope_1" }));
    expect(await documensoClient(config, fetcher as unknown as typeof fetch).create(input)).toBe("envelope_1");
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://signature.test/api/v2/envelope/create");
    const payload = JSON.parse(String((init!.body as FormData).get("payload")));
    expect(payload).toMatchObject({ externalId: "demande-1", meta: { language: "fr", distributionMethod: "NONE", envelopeExpirationPeriod: { unit: "day", amount: 12 } } });
    expect(payload.recipients).toHaveLength(1);
    expect(payload.recipients[0].fields.map((f: { type: string }) => f.type)).toEqual(["SIGNATURE", "DATE"]);
    expect(payload.recipients[0].accessAuth).toEqual(["TWO_FACTOR_AUTH"]);
    expect(Object.values(payload.meta.emailSettings)).not.toContain(true);
  });

  it("sans activation commerciale, n’accepte que les adresses de test", () => {
    expect(recipientAllowed(config, " Essai@example.test ")).toBe(true);
    expect(recipientAllowed(config, "client@example.test")).toBe(false);
    expect(recipientAllowed({ ...config, testRecipients: [] }, "")).toBe(false);
    expect(recipientAllowed({ ...config, live: true }, "client@example.test")).toBe(true);
  });

  it("lit la validation du code dans le journal, pour ce signataire et par e-mail uniquement", async () => {
    const signer = { id: 7, email: "client@example.test" };
    const entry = (data: object, type = "DOCUMENT_ACCESS_AUTH_2FA_VALIDATED") => ({ type, createdAt: "2026-12-30T10:00:00.000Z", data: { recipientId: 7, recipientEmail: signer.email, recipientName: "x", method: "email", ...data } });
    const read = (...pages: object[][]) => {
      let n = 0;
      return documensoClient(config, (async () => reply(200, { data: pages[n++], totalPages: pages.length })) as unknown as typeof fetch).codeValidated("e", signer);
    };
    expect(await read([entry({})])).toBe("2026-12-30T10:00:00.000Z");
    expect(await read([entry({}, "DOCUMENT_ACCESS_AUTH_2FA_FAILED")], [entry({})])).toBe("2026-12-30T10:00:00.000Z");
    for (const data of [{ recipientId: 8 }, { recipientEmail: "autre@example.test" }, { method: "external" }, { method: undefined }]) expect(await read([entry(data)])).toBeNull();
    expect(await read([])).toBeNull();
  });

  it("ne rejoue jamais une écriture, mais reprend une lecture", async () => {
    const down = vi.fn(async () => Promise.reject(new Error("coupure")));
    await expect(documensoClient(config, down as unknown as typeof fetch).distribute("e")).rejects.toMatchObject({ status: 0 });
    expect(down).toHaveBeenCalledTimes(1);
    const envelope = { id: "e", status: "PENDING", recipients: [], envelopeItems: [] };
    const flaky = vi.fn().mockResolvedValueOnce(reply(502)).mockResolvedValueOnce(reply(200, envelope));
    expect(await documensoClient(config, flaky as unknown as typeof fetch).get("e")).toMatchObject({ status: "PENDING" });
    const missing = vi.fn(async () => reply(404, { message: "Introuvable" }));
    await expect(documensoClient(config, missing as unknown as typeof fetch).get("e")).rejects.toMatchObject({ status: 404 });
    expect(missing).toHaveBeenCalledTimes(1);
  });

  it("refuse un fichier qui n’est pas un PDF et ne met jamais la clé dans une erreur", async () => {
    const html = vi.fn(async () => new Response("<html>"));
    const failure = await documensoClient(config, html as unknown as typeof fetch).signed("i").catch((e: Error) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).not.toContain(config.apiKey);
  });
});

describe("routes serveur", () => {
  const post = async (path: "webhook" | "sync", init: RequestInit) => {
    const { Route } = path === "webhook" ? await import("@/routes/api.webhooks.documenso") : await import("@/routes/api.signatures.sync");
    const handlers = (Route.options as unknown as { server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } } }).server.handlers;
    return (await handlers.POST({ request: new Request("https://app.test/x", { method: "POST", ...init }) })).status;
  };
  beforeEach(() => {
    for (const [k, v] of Object.entries({ DOCUMENSO_ENABLED: "true", DOCUMENSO_API_URL: config.apiUrl, DOCUMENSO_API_KEY: "cle", DOCUMENSO_WEBHOOK_SECRET: secret, DOCUMENSO_SYNC_SECRET: secret })) vi.stubEnv(k, v);
  });
  it("webhook : désactivé 404, secret absent ou faux 401, corps illisible 400, trop gros 413, inconnu 204", async () => {
    const headers = { "x-documenso-secret": secret };
    expect(await post("webhook", { body: "{}" })).toBe(401);
    expect(await post("webhook", { body: "{}", headers: { "x-documenso-secret": "faux" } })).toBe(401);
    expect(await post("webhook", { body: "{", headers })).toBe(400);
    expect(await post("webhook", { body: "x".repeat(600_000), headers })).toBe(413);
    expect(await post("webhook", { body: "{}", headers })).toBe(204);
    vi.stubEnv("DOCUMENSO_ENABLED", "false");
    expect(await post("webhook", { body: "{}", headers })).toBe(404);
  });
  it("contrôle périodique : secret obligatoire", async () => {
    expect(await post("sync", {})).toBe(401);
    vi.stubEnv("DOCUMENSO_SYNC_SECRET", "");
    expect(await post("sync", { headers: { authorization: "Bearer " } })).toBe(401);
  });
});

describe("PDF à signer", () => {
  const doc: DocumentData = { type: "Devis", number: "D-1", date: "2026-12-29T10:00:00Z", customer_name: "Client Fictif", customer_address: "", customer_email: "", vehicle: "Test", vat_rate: 20, lines: Array.from({ length: 1 }, () => ({ kind: "T1", label: "Travail", qty: 1, unit_price: 100 })) };
  const place = async (patch: Partial<DocumentData>) => {
    let slot: SignatureSlot | undefined;
    const pdf = await createDocument({ ...doc, ...patch, onSignatureSlot: (s) => void (slot = s) });
    return { slot, pages: pdf.getNumberOfPages() };
  };
  it("donne un emplacement dans la page, y compris sur plusieurs pages", async () => {
    const one = await place({});
    expect(one).toMatchObject({ slot: { page: 1 }, pages: 1 });
    const many = await place({ lines: Array.from({ length: 45 }, () => doc.lines[0]!) });
    expect(many.slot!.page).toBeGreaterThan(1);
    for (const { slot } of [one, many]) for (const b of [slot!.signature, slot!.date]) expect(b.positionY + b.height).toBeLessThan(92);
  });
  it("n’en réserve pas pour une facture ou un devis déjà accepté", async () => {
    expect((await place({ type: "Facture" })).slot).toBeUndefined();
    expect((await place({ accepted: "2026-12-29T10:00:00Z" })).slot).toBeUndefined();
  });
});

it("chaque état a un libellé et seuls les états vivants bloquent un nouvel envoi", () => {
  expect(Object.keys(signatureLabels).filter(signatureActive)).toEqual(["preparation", "envoye", "consulte", "signe"]);
});
