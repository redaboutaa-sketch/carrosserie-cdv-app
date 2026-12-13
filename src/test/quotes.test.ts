import { describe, expect, it } from "vitest";
import { makeDemo } from "@/lib/workshop";
import { company, companyMissingFields, quoteDemo, totals, type QuoteState } from "@/lib/quotes";

const cases = makeDemo().cases;
const empty: QuoteState = { quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } };
const now = "2026-12-10T10:00:00Z";
const base = {
  case_id: cases[0]!.id,
  customer_name: "Jean Martin",
  customer_email: "jean.fictif@example.fr",
  customer_address: "",
  vat_rate: 20,
  lines: [{ kind: "T1", label: "Main-d’œuvre T1", qty: 2, unit_price: 95 }],
};
const created = () => quoteDemo(empty, "save", null, base, now, cases);

describe("devis", () => {
  it("calcule HT, TVA 20 % et TTC", () => {
    expect(totals([
      { kind: "T1", label: "x", qty: 2, unit_price: 95 },
      { kind: "Peinture", label: "y", qty: 1.5, unit_price: 85 },
    ], 20)).toEqual({ ht: 317.5, vat: 63.5, ttc: 381 });
  });
  it("numérote les devis chronologiquement", () => {
    const s = quoteDemo(created(), "save", null, base, now, cases);
    expect(s.quotes.map((q) => q.number)).toEqual(["D-2026-0002", "D-2026-0001"]);
  });
  it("permet l’envoi avant acceptation et passe le brouillon à Envoyé", () => {
    const s = quoteDemo(created(), "send", "quote-1", {}, now);
    expect(s.quotes[0]!.status).toBe("Envoyé");
    expect(s.quotes[0]!.send_status).toBe("Mode test");
    expect(() => quoteDemo(s, "invoice", "quote-1", {}, now)).toThrow("devis accepté");
  });
  it("enregistre un accord externe sans envoi, avec mode, date, collaborateur et justificatif", () => {
    const s = quoteDemo(created(), "accept", "quote-1", { method: "Courrier", proof_path: "case/accord.pdf" }, now);
    expect(s.quotes[0]!.status).toBe("Accepté");
    expect(s.quotes[0]!.accepted_at).toBe(now);
    expect(s.quotes[0]!.accepted_by).toBe("demo");
    expect(s.quotes[0]!.accepted_method).toBe("Courrier");
    expect(s.quotes[0]!.accepted_proof_path).toBe("case/accord.pdf");
    expect(s.quotes[0]!.sent_at).toBeNull();
  });
  it("accepte un accord après envoi et conserve Accepté lors d’un renvoi", () => {
    let s = quoteDemo(created(), "send", "quote-1", {}, now);
    s = quoteDemo(s, "accept", "quote-1", { method: "E-mail" }, now);
    s = quoteDemo(s, "send", "quote-1", {}, "2026-12-10T11:00:00Z");
    expect(s.quotes[0]!.status).toBe("Accepté");
    expect(s.quotes[0]!.accepted_method).toBe("E-mail");
  });
  it("ne modifie pas un devis accepté lorsqu’un autre devis est refusé", () => {
    let s = quoteDemo(created(), "accept", "quote-1", { method: "Signature" }, now);
    s = quoteDemo(s, "save", null, base, now, cases);
    s = quoteDemo(s, "refuse", "quote-2", {}, now);
    expect(s.quotes.find((q) => q.id === "quote-1")!.status).toBe("Accepté");
    expect(s.quotes.find((q) => q.id === "quote-2")!.status).toBe("Refusé");
  });
  it("renvoie la facture existante lors d’une répétition sans créer de doublon", () => {
    let s = quoteDemo(created(), "accept", "quote-1", { method: "Signature" }, now);
    s = quoteDemo(s, "invoice", "quote-1", {}, now);
    const repeated = quoteDemo(s, "invoice", "quote-1", {}, "2026-12-10T12:00:00Z");
    expect(repeated.invoices).toHaveLength(1);
    expect(repeated.invoices[0]!.number).toBe("F-2026-0001");
    expect(repeated.invoices[0]!.issued_at).toBe(now);
    expect(repeated.quotes[0]!.status).toBe("Facturé");
  });
  it("identifie chaque information légale manquante avant envoi ou facturation", () => {
    expect(companyMissingFields(company)).toEqual([
      "Forme juridique", "Capital", "SIRET", "TVA intracommunautaire", "Assurance professionnelle",
    ]);
    expect(companyMissingFields({ ...company, legal_form: "SARL", capital: "10 000 €", siret: "12345678901234", vat_number: "FR00123456789", insurance: "Assureur fictif · contrat test" })).toEqual([]);
  });
});
