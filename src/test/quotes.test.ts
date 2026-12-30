import { describe, expect, it } from "vitest";
import { makeDemo } from "@/lib/workshop";
import { company, companyMissingFields, draftDemo, lineTotal, quoteContact, quoteDemo, totals, type QuoteInput, type QuoteState } from "@/lib/quotes";
import { createDocument } from "@/lib/quote-pdf";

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
    ], 20)).toMatchObject({ ht: 317.5, vat: 63.5, ttc: 381 });
  });
  it("applique le taux de TVA de chaque ligne et garde le taux du document pour les anciennes lignes", () => {
    const t = totals([
      { kind: "T1", label: "Main-d’œuvre", qty: 2, unit_price: 95, vat_rate: 20 },
      { kind: "Autre", label: "Prestation à taux réduit", qty: 1, unit_price: 100, vat_rate: 10 },
      { kind: "Pièce", label: "Ancienne ligne sans taux", qty: 1, unit_price: 10 },
    ], 20);
    expect(t).toEqual({
      ht: 300, vat: 50, ttc: 350,
      rates: [{ rate: 10, ht: 100, vat: 10 }, { rate: 20, ht: 200, vat: 40 }],
    });
    expect(() => quoteDemo(empty, "save", null, { ...base, lines: [{ kind: "T1", label: "x", qty: 1, unit_price: 1, vat_rate: 120 }] }, now, cases)).toThrow("TVA");
  });
  it("numérote les devis chronologiquement", () => {
    const s = quoteDemo(created(), "save", null, base, now, cases);
    expect(s.quotes.map((q) => q.number)).toEqual(["D-2026-0002", "D-2026-0001"]);
  });
  const finalized = () => quoteDemo(created(), "finalize", "quote-1", {}, now);
  it("exige la finalisation avant tout envoi ou accord, puis fige le contenu", () => {
    for (const a of ["send", "accept"] as const) expect(() => quoteDemo(created(), a, "quote-1", { method: "Signature" }, now)).toThrow("Finalisez");
    expect(() => quoteDemo(finalized(), "save", "quote-1", base, now, cases)).toThrow("brouillon");
    expect(() => quoteDemo(finalized(), "finalize", "quote-1", {}, now)).toThrow("déjà");
  });
  it("permet l’envoi avant acceptation et passe le devis finalisé à Envoyé", () => {
    const s = quoteDemo(finalized(), "send", "quote-1", {}, now);
    expect(s.quotes[0]!.status).toBe("Envoyé");
    expect(s.quotes[0]!.send_status).toBe("Mode test");
    expect(() => quoteDemo(s, "invoice", "quote-1", {}, now)).toThrow("devis accepté");
  });
  it("enregistre un accord externe sans envoi, avec mode, date, collaborateur et justificatif", () => {
    const s = quoteDemo(finalized(), "accept", "quote-1", { method: "Courrier", proof_path: "case/accord.pdf" }, now);
    expect(s.quotes[0]!.status).toBe("Accepté");
    expect(s.quotes[0]!.accepted_at).toBe(now);
    expect(s.quotes[0]!.accepted_by).toBe("demo");
    expect(s.quotes[0]!.accepted_method).toBe("Courrier");
    expect(s.quotes[0]!.accepted_proof_path).toBe("case/accord.pdf");
    expect(s.quotes[0]!.sent_at).toBeNull();
  });
  it("accepte un accord après envoi et conserve Accepté lors d’un renvoi", () => {
    let s = quoteDemo(finalized(), "send", "quote-1", {}, now);
    s = quoteDemo(s, "accept", "quote-1", { method: "E-mail" }, now);
    s = quoteDemo(s, "send", "quote-1", {}, "2026-12-10T11:00:00Z");
    expect(s.quotes[0]!.status).toBe("Accepté");
    expect(s.quotes[0]!.accepted_method).toBe("E-mail");
  });
  it("ne modifie pas un devis accepté lorsqu’un autre devis est refusé", () => {
    let s = quoteDemo(finalized(), "accept", "quote-1", { method: "Signature" }, now);
    s = quoteDemo(s, "save", null, base, now, cases);
    s = quoteDemo(s, "refuse", "quote-2", {}, now);
    expect(s.quotes.find((q) => q.id === "quote-1")!.status).toBe("Accepté");
    expect(s.quotes.find((q) => q.id === "quote-2")!.status).toBe("Refusé");
  });
  it("renvoie la facture existante lors d’une répétition sans créer de doublon", () => {
    let s = quoteDemo(finalized(), "accept", "quote-1", { method: "Signature" }, now);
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
  it("arrondit chaque ligne au centime et additionne les montants affichés", () => {
    const lines = [
      { kind: "Pièce", label: "a", qty: 1.15, unit_price: 19.99 },
      { kind: "Pièce", label: "b", qty: 1, unit_price: 1.005 },
      { kind: "T1", label: "c", qty: 0.7, unit_price: 85 },
    ];
    expect(lines.map(lineTotal)).toEqual([22.99, 1.01, 59.5]);
    expect(totals(lines, 20)).toMatchObject({ ht: 83.5, vat: 16.7, ttc: 100.2 });
    expect(totals([{ kind: "x", label: "x", qty: 3, unit_price: 0.1 }], 5.5)).toMatchObject({ ht: 0.3, vat: 0.02, ttc: 0.32 });
  });
  it("reprend les coordonnées de la fiche client liée au véhicule choisi", () => {
    const c = { ...cases[0]!, vehicle_id: "v1", client_name: "Nom saisi à la réception" };
    const registry = {
      vehicles: [{ id: "v1", customer_id: "c1" }],
      customers: [{ id: "c1", kind: "Assurance", name: "Assureur Fictif", email: "sinistres@example.fr", address: "1 rue Test", postal_code: "59000", city: "Lille" }],
    } as never;
    expect(quoteContact(c, registry)).toEqual({
      name: "Assureur Fictif", email: "sinistres@example.fr", address: "1 rue Test, 59000 Lille", kind: "Assurance",
    });
    expect(quoteContact({ ...c, vehicle_id: null }, registry)).toEqual({
      name: "Nom saisi à la réception", email: "", address: "", kind: undefined,
    });
  });
  it("répartit un long devis sur plusieurs pages sans écrire sous la marge basse", async () => {
    const lines = Array.from({ length: 70 }, (_, i) => ({
      kind: "Pièce", label: `Pièce fictive ${i + 1} avec une désignation très longue qui doit revenir à la ligne sans chevaucher la suivante ni les colonnes de prix`, qty: 1, unit_price: 10,
    }));
    const pdf = await createDocument({ type: "Devis", number: "D-TEST", date: now, customer_name: "Client fictif", customer_address: "Adresse fictive très longue ".repeat(6), customer_email: "client.fictif@example.fr", vehicle: "Renault Clio · TEST-123", lines, vat_rate: 20, draft: true });
    const pages = pdf.getNumberOfPages();
    expect(pages).toBeGreaterThan(2);
    const out = pdf.output();
    expect(out).toContain(`${pages} / ${pages}`);
    expect(out).toContain("700,00");
    expect(out).toContain("840,00");
  });
  it("génère une facture et un devis au modèle Carrosserie de Vendeville", async () => {
    const issuer = {
      ...company,
      siret: "13302266500011",
      legal_form: "SAS",
    };
    const lines = [
      { kind: "Pièce", label: "Pare-brise", qty: 1, unit_price: 651.15, vat_rate: 20 },
      { kind: "T1", label: "Main-d’œuvre", qty: 3.2, unit_price: 85, vat_rate: 20 },
    ];
    const inv = await createDocument(
      {
        type: "Facture",
        number: "685",
        date: "2026-10-28T10:00:00Z",
        serviceDate: "2026-10-26T10:00:00Z",
        quoteNumber: "685",
        quoteDate: "2026-10-26T10:00:00Z",
        customer_name: "TRUCK TECHNIC",
        customer_address: "24 rue André Ampère, 95310 Saint-Ouen-l'Aumône",
        customer_email: "",
        vehicle: "MERCEDES GLC · GQ-159-PK",
        lines,
        vat_rate: 20,
      },
      issuer,
    );
    const invOut = inv.output();
    expect(inv.getNumberOfPages()).toBe(1);
    expect(invOut).toContain("FACTURE");
    expect(invOut).toContain("NET");
    expect(invOut).toContain("923,15");
    expect(invOut).toContain("1 107,78");

    const q = await createDocument(
      {
        type: "Devis",
        number: "D-2026-0001",
        date: "2026-10-26T10:00:00Z",
        customer_name: "TRUCK TECHNIC",
        customer_address: "24 rue André Ampère, 95310 Saint-Ouen-l'Aumône",
        customer_email: "contact@example.fr",
        vehicle: "MERCEDES GLC · GQ-159-PK",
        lines,
        vat_rate: 20,
      },
      issuer,
    );
    const qOut = q.output();
    expect(q.getNumberOfPages()).toBe(1);
    expect(qOut).toContain("DEVIS");
    expect(qOut).toContain("ACCORD CLIENT");
    expect(qOut).toContain("MONTANT DU DEVIS");
  });
});

describe("factures brouillon et facturation directe", () => {
  const cases = makeDemo().cases;
  const now = "2026-12-23T10:00:00Z";
  const input: QuoteInput = {
    case_id: cases[0]!.id,
    customer_name: "Client fictif",
    customer_email: "",
    customer_address: "",
    vat_rate: 20,
    lines: [{ kind: "Pièce", label: "Pièce fictive", qty: 1, unit_price: 100, vat_rate: 20 }],
  };
  const accepted = () => {
    const s = quoteDemo({ quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } }, "save", null, input, now, cases);
    return quoteDemo(quoteDemo(s, "finalize", s.quotes[0]!.id, {}, now), "accept", s.quotes[0]!.id, { method: "Signature" }, now, cases);
  };
  it("convertit un devis accepté en un seul brouillon modifiable, sans numéro, en conservant le devis", () => {
    const s0 = accepted();
    const a = draftDemo(s0, "from_quote", s0.quotes[0]!.id, {}, now, cases);
    const again = draftDemo(a.state, "from_quote", s0.quotes[0]!.id, {}, now, cases);
    expect(again.id).toBe(a.id);
    expect(again.state.drafts).toHaveLength(1);
    expect(again.state.invoices).toHaveLength(0);
    expect(again.state.quotes[0]?.status).toBe("Accepté");
    const edited = draftDemo(again.state, "save", a.id, { ...input, lines: [{ ...input.lines[0]!, unit_price: 150 }] }, now, cases);
    expect(edited.state.drafts?.[0]?.lines[0]?.unit_price).toBe(150);
    expect(edited.state.quotes[0]?.lines[0]?.unit_price).toBe(100);
  });
  it("l’émission crée la facture numérotée avec les montants du brouillon, supprime le brouillon et marque le devis Facturé", () => {
    const s0 = accepted();
    const a = draftDemo(s0, "from_quote", s0.quotes[0]!.id, {}, now, cases);
    const edited = draftDemo(a.state, "save", a.id, { ...input, lines: [{ ...input.lines[0]!, unit_price: 150 }] }, now, cases);
    const issued = draftDemo(edited.state, "issue", a.id, {}, now, cases);
    expect(issued.state.drafts).toHaveLength(0);
    expect(issued.state.invoices[0]).toMatchObject({ number: "F-2026-0001", quote_id: s0.quotes[0]!.id });
    expect(totals(issued.state.invoices[0]!.lines, 20).ttc).toBe(180);
    expect(issued.state.quotes[0]?.status).toBe("Facturé");
    expect(() => draftDemo(issued.state, "from_quote", s0.quotes[0]!.id, {}, now, cases)).toThrow("déjà facturé");
  });
  it("refuse de convertir un devis non accepté", () => {
    const s = quoteDemo({ quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } }, "save", null, input, now, cases);
    expect(() => draftDemo(s, "from_quote", s.quotes[0]!.id, {}, now, cases)).toThrow("accepté");
  });
  it("facture directement un dossier sans devis", () => {
    const a = draftDemo({ quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } }, "save", null, input, now, cases);
    expect(a.state.drafts?.[0]).toMatchObject({ quote_id: null, case_id: cases[0]!.id });
    const issued = draftDemo(a.state, "issue", a.id, {}, now, cases);
    expect(issued.state.invoices[0]).toMatchObject({ number: "F-2026-0001", quote_id: null });
    expect(issued.state.quotes).toHaveLength(0);
  });
  it("supprimer un brouillon ne crée aucune facture et laisse le devis accepté", () => {
    const s0 = accepted();
    const a = draftDemo(s0, "from_quote", s0.quotes[0]!.id, {}, now, cases);
    const removed = draftDemo(a.state, "delete", a.id, {}, now, cases);
    expect(removed.state.drafts).toHaveLength(0);
    expect(removed.state.invoices).toHaveLength(0);
    expect(removed.state.quotes[0]?.status).toBe("Accepté");
  });
});
