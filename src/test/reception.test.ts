import { describe, expect, it } from "vitest";
import { lookupPlate, receptionSlot, receptionStage, searchCustomers, similarCustomers } from "@/lib/reception";
import { makeRegistry } from "@/lib/registry";
import { makeDemo } from "@/lib/workshop";

const cases = makeDemo().cases;
const registry = makeRegistry(cases);
describe("réception", () => {
  it("retrouve le véhicule, son client et les dossiers ouverts quelle que soit la saisie de la plaque", () => {
    const c = cases.find((x) => !x.returned_at)!;
    const found = lookupPlate(` ${c.plate.replace(/-/g, " ").toLowerCase()}`, registry, cases)!;
    expect(found.owner?.name).toBe(c.client_name);
    expect(found.open.map((x) => x.id)).toContain(c.id);
    expect(lookupPlate("ZZ", registry, cases)).toBeNull();
    expect(lookupPlate("ZZ-999-ZZ", registry, cases)).toMatchObject({ vehicle: undefined, owner: undefined, open: [], past: 0 });
  });
  it("cherche un client par nom sans accent ou par téléphone", () => {
    const customers = [{ ...registry.customers[0]!, id: "a", name: "Hélène Dupré", phone: "+33 6 12 34 56 78", email: "helene@example.test" }];
    for (const q of ["dupre helene", "06 12 34", "helene@"]) expect(searchCustomers(q, customers)).toHaveLength(1);
    expect(searchCustomers("", customers)).toEqual([]);
    expect(similarCustomers({ name: "dupré hélène", phone: "", email: "" }, customers)).toHaveLength(1);
    expect(similarCustomers({ name: "Autre", phone: "0612345678", email: "" }, customers)).toHaveLength(1);
    expect(similarCustomers({ name: "Autre", phone: "", email: "" }, customers)).toEqual([]);
  });
  it("déduit l’étape de la réception : jamais avant un devis accepté", () => {
    const at = "2026-12-25T10:00:00Z";
    for (const quote_state of ["aucun", "brouillon", "envoye", "expire", "refuse", "annule"] as const)
      for (const draft of [false, true]) expect(receptionStage({ quote_state, reception_confirmed_at: at }, draft)).toBe("devis");
    expect(receptionStage({}, false)).toBe("devis");
    const ok = { quote_state: "accepte" } as const;
    expect(receptionStage(ok, false)).toBe("a-planifier");
    expect(receptionStage({ ...ok, reception_at: at, reception_confirmed_at: at }, false)).toBe("a-recevoir");
    expect(receptionStage(ok, true)).toBe("en-cours");
    expect(receptionStage({ ...ok, reception_origin: "devis" }, false)).toBe("a-transmettre");
    expect(receptionStage({ reception_origin: "historique", sent_to_workshop_at: at }, false)).toBe("terminee");
  });
  it("rendez-vous : provisoire avant l’accord, confirmé après, bloqué si le devis tombe", () => {
    const at = "2026-12-25T10:00:00Z";
    expect(receptionSlot({ quote_state: "envoye" })).toBe("aucun");
    expect(receptionSlot({ quote_state: "envoye", reception_at: at })).toBe("provisoire");
    expect(receptionSlot({ quote_state: "accepte", reception_at: at })).toBe("provisoire");
    expect(receptionSlot({ quote_state: "accepte", reception_at: at, reception_confirmed_at: at })).toBe("confirme");
    for (const quote_state of ["refuse", "annule", "expire"] as const) expect(receptionSlot({ quote_state, reception_at: at, reception_confirmed_at: at })).toBe("bloque");
  });
});
