import { describe, expect, it } from "vitest";
import { deliveryFacts, settled, type Delivery } from "@/lib/delivery";

const row = (p: Partial<Delivery> = {}): Delivery => ({
  id: "c", plate: "AA", brand: "", model: "", client: "", returned_at: null, expected: null, group: "pret", tasks: 2, done: 2, quality_at: "2026-12-25T10:00:00Z", declined: false, override: false,
  email: "Envoyé", entry: true, exit: "aucun", invoices: 1, to_invoice: false, unpaid: false, insured: false, insurance_pending: false, confirmed: false, customer_due: 0, insurance_due: 0, ...p,
});
const of = (label: string, p: Partial<Delivery> = {}) => { const f = deliveryFacts(row(p)).find((x) => x.label === label)!; return [f.value.replace(/\s/g, " "), f.state]; };

describe("espace Livraison", () => {
  it("règlement et assurance : montants seulement quand la base les donne", () => {
    expect(of("Règlement client")).toEqual(["Réglé", "ok"]);
    expect(of("Règlement client", { unpaid: true, customer_due: 120 })).toEqual(["Reste à payer : 120,00 €", "todo"]);
    expect(of("Règlement client", { unpaid: true, customer_due: null })).toEqual(["Reste à payer", "todo"]);
    expect(of("Règlement client", { to_invoice: true, invoices: 0 })).toEqual(["—", "na"]);
    expect(of("Assurance", { insured: true, insurance_pending: true, insurance_due: 90 })).toEqual(["Attendu : 90,00 €", "todo"]);
    expect(of("Assurance")).toEqual(["Non concernée", "na"]);
  });
  it("devis refusé ou dérogation : pas de contrôle réclamé", () => {
    expect(of("Contrôle qualité", { quality_at: null, declined: true })[1]).toBe("na");
    expect(of("Contrôle qualité", { quality_at: null, override: true })[1]).toBe("na");
    expect(of("Contrôle qualité", { quality_at: null })).toEqual(["À faire", "todo"]);
    expect(of("Client", { quality_at: null, email: "" })).toEqual(["Après le contrôle", "na"]);
  });
  it("clôture simple seulement quand tout est facturé et réglé, assurance comprise", () => {
    expect(settled(row())).toBe(true);
    for (const p of [{ to_invoice: true }, { unpaid: true }, { insurance_pending: true }]) expect(settled(row(p))).toBe(false);
  });
});
