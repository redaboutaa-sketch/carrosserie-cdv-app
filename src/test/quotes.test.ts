import { describe, expect, it } from "vitest";
import { makeDemo } from "@/lib/workshop";
import { quoteDemo, totals, type QuoteState } from "@/lib/quotes";

const cases = makeDemo().cases;
const empty: QuoteState = { quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } };
const now = "2026-12-10T10:00:00Z";
const base = {
  case_id: cases[0]!.id,
  customer_name: "Jean Martin",
  customer_email: "",
  customer_address: "",
  vat_rate: 20,
  lines: [{ kind: "T1", label: "Main-d’œuvre T1", qty: 2, unit_price: 95 }],
};
const created = () => quoteDemo(empty, "save", null, base, now, cases);

describe("devis", () => {
  it("calcule HT, TVA 20 % et TTC", () => {
    expect(
      totals(
        [
          { kind: "T1", label: "x", qty: 2, unit_price: 95 },
          { kind: "Peinture", label: "y", qty: 1.5, unit_price: 85 },
        ],
        20,
      ),
    ).toEqual({ ht: 317.5, vat: 63.5, ttc: 381 });
  });
  it("numérote les devis chronologiquement", () => {
    const s = quoteDemo(created(), "save", null, base, now, cases);
    expect(s.quotes.map((q) => q.number)).toEqual(["D-2026-0002", "D-2026-0001"]);
  });
  it("refuse l’envoi et la facture avant acceptation", () => {
    const s = created(),
      id = s.quotes[0]!.id;
    expect(() => quoteDemo(s, "send", id, {}, now)).toThrow();
    expect(() => quoteDemo(s, "invoice", id, {}, now)).toThrow();
  });
  it("transforme un devis accepté en une seule facture figée", () => {
    let s = created();
    const id = s.quotes[0]!.id;
    s = quoteDemo(s, "accept", id, { method: "Signature" }, now);
    s = quoteDemo(s, "send", id, {}, now);
    s = quoteDemo(s, "invoice", id, {}, now);
    expect(s.invoices[0]!.number).toBe("F-2026-0001");
    expect(s.quotes[0]!.status).toBe("Facturé");
    expect(() => quoteDemo(s, "invoice", id, {}, now)).toThrow();
    expect(() => quoteDemo(s, "save", id, base, now)).toThrow();
  });
});
