import { describe, expect, it } from "vitest";
import { bodyworkLines, findRateByLabel, mechanicLines, partsMargin, windshieldLines } from "@/lib/quote-builders";
import { insuranceSplit, quoteDemo, totals, validateQuote, type QuoteInput, type QuoteState } from "@/lib/quotes";
import { makeRateDemo, type ServiceRate } from "@/lib/rates";
import { makeDemo } from "@/lib/workshop";

const rates = makeRateDemo();
const meca = { kind: "P-meca", label: "Main-d’œuvre mécanique", price: 80, vat_rate: 20 };
const input = (p: Partial<QuoteInput>): QuoteInput => ({
  case_id: "c1",
  customer_name: "Client fictif",
  customer_email: "",
  customer_address: "",
  vat_rate: 20,
  lines: [{ kind: "Pièce", label: "Pièce fictive", qty: 1, unit_price: 100, vat_rate: 20 }],
  ...p,
});

describe("génération assistée des devis", () => {
  it("mécanique : la main-d’œuvre vaut le nombre d’heures multiplié par le tarif horaire", () => {
    const lines = mechanicLines({ nature: "Vidange", hours: 1.5, rate: meca, parts: [], supplies: 0, discount: 0, vat_rate: 20 });
    expect(lines).toEqual([{ kind: "P-meca", label: "Main-d’œuvre mécanique · Vidange", qty: 1.5, unit_price: 80, vat_rate: 20 }]);
    expect(totals(lines, 20).ht).toBe(120);
  });
  it("mécanique : pièces avec prix d’achat interne, fournitures et remise déduite du total", () => {
    const lines = mechanicLines({
      nature: "",
      hours: 2,
      rate: meca,
      parts: [{ label: "Filtre fictif", qty: 2, cost: 6, price: 10 }],
      supplies: 15,
      discount: 20,
      vat_rate: 20,
    });
    expect(lines.map((l) => l.kind)).toEqual(["P-meca", "Pièce", "Autre", "Remise"]);
    expect(lines[1]).toMatchObject({ cost: 6, unit_price: 10, qty: 2 });
    expect(totals(lines, 20)).toMatchObject({ ht: 175, ttc: 210 });
    expect(partsMargin(lines)).toEqual({ known: 1, margin: 8, rate: 40 });
  });
  it("mécanique : n’invente ni tarif ni contenu", () => {
    expect(() => mechanicLines({ nature: "", hours: 1, rate: { ...meca, price: 0 }, parts: [], supplies: 0, discount: 0, vat_rate: 20 })).toThrow("tarif horaire");
    expect(() => mechanicLines({ nature: "", hours: 0, rate: null, parts: [], supplies: 0, discount: 50, vat_rate: 20 })).toThrow("au moins");
  });
  it("carrosserie : les temps saisis reprennent les tarifs de la grille (T1 95 €, peinture 85 €)", () => {
    const lines = bodyworkLines(rates, { T1: 2, Peinture: 1, T2: 0 });
    expect(lines.map((l) => [l.kind, l.qty, l.unit_price])).toEqual([["T1", 2, 95], ["Peinture", 1, 85]]);
    expect(() => bodyworkLines(rates, {})).toThrow();
  });
  it("pare-brise : vitrage référencé, dépose-repose et seules les prestations chiffrées", () => {
    const lines = windshieldLines({
      glazing: "Pare-brise",
      brand: "Marque fictive",
      oem: "OEM123",
      aftermarket: "EQ456",
      cost: 150,
      price: 300,
      hours: 2,
      rate: { kind: "Autre", label: "Dépose et repose du vitrage", price: 70, vat_rate: 20 },
      extras: [{ label: "Kit de collage", price: 25 }, { label: "Calibrage ADAS", price: 0 }],
      vat_rate: 20,
    });
    expect(lines.map((l) => l.label)).toEqual(["Pare-brise · Marque fictive · OEM OEM123 · Réf. EQ456", "Dépose et repose du vitrage", "Kit de collage"]);
    expect(lines[0]).toMatchObject({ kind: "Pièce", cost: 150 });
    expect(totals(lines, 20).ht).toBe(465);
  });
  it("retrouve un tarif de la grille par son nom, sans tenir compte des accents", () => {
    const grid: ServiceRate[] = [{ ...rates[0]!, id: "x", service_key: "P-adas", label: "Calibrage ADAS caméra", category: "Pare-brise", pricing: "Forfait", price: 120 }];
    expect(findRateByLabel(grid, "Calibrage ADAS", "Pare-brise")?.price).toBe(120);
    expect(findRateByLabel(grid, "Réparation d’impact", "Pare-brise")).toBeUndefined();
  });
});

describe("remise et assurance", () => {
  it("accepte une remise négative mais refuse un total négatif ou un prix négatif hors remise", () => {
    const remise = { kind: "Remise", label: "Remise", qty: 1, unit_price: -30, vat_rate: 20 };
    expect(() => validateQuote(input({ lines: [...input({}).lines, remise] }))).not.toThrow();
    expect(() => validateQuote(input({ lines: [{ ...remise, unit_price: -130 }, ...input({}).lines] }))).toThrow("négatif");
    expect(() => validateQuote(input({ lines: [{ kind: "Pièce", label: "x", qty: 1, unit_price: -1 }] }))).toThrow("invalide");
    expect(() => validateQuote(input({ lines: [{ ...remise, unit_price: 30 }, ...input({}).lines] }))).toThrow("invalide");
  });
  it("distingue le total, la prise en charge de l’assurance et le reste à payer par le client", () => {
    const split = insuranceSplit(600, { name: "Assureur fictif", claim_number: "S-1", deductible: 80, covered: 520 });
    expect(split).toMatchObject({ covered: 520, customer: 80 });
    expect(insuranceSplit(600, {}).customer).toBe(600);
  });
  it("refuse une prise en charge supérieure au total du devis", () => {
    expect(() => validateQuote(input({ insurance: { name: "", claim_number: "", deductible: 0, covered: 121 } }))).toThrow("dépasse");
    expect(() => validateQuote(input({ insurance: { name: "", claim_number: "", deductible: 0, covered: 120 } }))).not.toThrow();
  });
  it("la facture reprend l’assurance du devis", () => {
    const cases = makeDemo().cases;
    const empty: QuoteState = { quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } };
    const now = "2026-12-23T10:00:00Z";
    const insurance = { name: "Assureur fictif", claim_number: "S-2", deductible: 50, covered: 70 };
    let s = quoteDemo(empty, "save", null, input({ case_id: cases[0]!.id, insurance }), now, cases);
    const id = s.quotes[0]!.id;
    s = quoteDemo(s, "finalize", id, {}, now, cases);
    s = quoteDemo(s, "accept", id, { method: "Signature" }, now, cases);
    s = quoteDemo(s, "invoice", id, {}, now, cases);
    expect(s.invoices[0]?.insurance).toEqual(insurance);
  });
});
