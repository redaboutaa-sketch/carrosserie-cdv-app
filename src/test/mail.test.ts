// @vitest-environment node
import { createServer, type Server } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliver, mailer, smtpFailure, type Message } from "@/lib/mail.server";
import { createDocument, type DocumentData } from "@/lib/quote-pdf";
import { caseMileage, validateQuote } from "@/lib/quotes";

const smtp = (patch: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "", SMTP_USERNAME: "contact@example.test", SMTP_PASSWORD: "mot-de-passe-fictif", SMTP_FROM_ADDRESS: "", SMTP_FROM_NAME: "", SMTP_REPLY_TO: "", MAIL_TEST_RECIPIENT: "", ...patch })) vi.stubEnv(k, v);
};
const message: Message = { to: { email: "client@example.test", name: "Client Fictif" }, company: "Atelier", subject: "Essai", text: "Bonjour", html: "<p>Bonjour</p>", tags: [], key: "essai-1" };
afterEach(() => void vi.unstubAllEnvs());

describe("transport des e-mails", () => {
  it("utilise la boîte SMTP si elle est réglée, sinon Brevo, et jamais l’un à la place de l’autre en silence", () => {
    vi.stubEnv("BREVO_API_KEY", "cle");
    vi.stubEnv("SMTP_HOST", "");
    expect(mailer()).toMatchObject({ kind: "brevo" });
    smtp();
    expect(mailer()).toMatchObject({ kind: "smtp", senderEmail: "contact@example.test", smtp: { port: 465 } });
    smtp({ SMTP_PASSWORD: "" });
    expect(mailer()).toBeNull();
    vi.stubEnv("SMTP_HOST", "");
    vi.stubEnv("BREVO_API_KEY", "");
    expect(mailer()).toBeNull();
  });
  it("distingue un refus certain d’un envoi incertain, sans reprendre le texte du serveur", () => {
    expect(smtpFailure({ code: "EAUTH", responseCode: 535 })).toMatchObject({ status: "refused" });
    expect(smtpFailure({ code: "EENVELOPE", responseCode: 550, response: "550 client@example.test inconnu" })).toEqual({ status: "refused", reason: "refus du serveur d’envoi (550)" });
    expect(smtpFailure({ code: "ETIMEDOUT", command: "CONN" })).toMatchObject({ status: "refused" });
    expect(smtpFailure({ code: "ETIMEDOUT", command: "DATA" })).toEqual({ status: "uncertain" });
    expect(smtpFailure({ code: "ESOCKET" })).toEqual({ status: "uncertain" });
  });
  it("n’envoie rien, ni mot de passe, à un serveur sans chiffrement", async () => {
    const seen: string[] = [];
    const server: Server = createServer((s) => {
      s.write("220 essai\r\n");
      s.on("error", () => undefined);
      s.on("data", (d) => {
        seen.push(String(d));
        s.write(/^EHLO/i.test(String(d)) ? "250 essai\r\n" : "502 non\r\n");
      });
    });
    const port = await new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
    smtp({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port) });
    const sent = await deliver(mailer()!, message);
    server.close();
    expect(sent.status).toBe("refused");
    expect(seen.join()).not.toMatch(/AUTH|MAIL FROM/i);
  });
});

describe("kilométrage de la facture", () => {
  const doc: DocumentData = { type: "Facture", number: "F-1", date: "2026-12-30T10:00:00Z", customer_name: "Client Fictif", customer_address: "", customer_email: "", vehicle: "Test", vat_rate: 20, lines: [{ kind: "T1", label: "Travail", qty: 1, unit_price: 100 }] };
  // Sans réseau : le logo est facultatif.
  beforeEach(() => void vi.stubGlobal("fetch", async () => new Response(null, { status: 404 })));
  afterEach(() => void vi.unstubAllGlobals());
  const text = async (patch: Partial<DocumentData>) => (await createDocument({ ...doc, ...patch })).output();
  it("s’imprime s’il est connu, jamais à zéro ni sur un devis", async () => {
    expect(await text({ mileage: 42_100 })).toContain("Kilométrage : 42 100 km".replace("é", "\u00e9"));
    for (const patch of [{ mileage: null }, { mileage: 0 }, {}, { type: "Devis" as const, mileage: 42_100 }]) expect(await text(patch)).not.toContain("trage :");
  });
  it("vient du dossier et se contrôle à la saisie", () => {
    expect(caseMileage([{ id: "a", mileage: 1200 }, { id: "b", mileage: 0 }], "a")).toBe(1200);
    expect(caseMileage([{ id: "b", mileage: 0 }], "b")).toBeNull();
    const base = { case_id: "a", customer_name: "x", customer_email: "", customer_address: "", vat_rate: 20, lines: doc.lines };
    for (const mileage of [0, -1, 1.5, 99_999_999]) expect(() => validateQuote({ ...base, mileage })).toThrow("Kilométrage");
    expect(() => validateQuote({ ...base, mileage: null })).not.toThrow();
  });
});
