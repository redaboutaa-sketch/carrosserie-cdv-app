import { describe, expect, it } from "vitest";
import { lookupPlate, receptionStage, searchCustomers, similarCustomers } from "@/lib/reception";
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
  it("déduit l’étape de la réception des données du dossier", () => {
    const at = "2026-12-25T10:00:00Z";
    expect(receptionStage({}, false, false)).toBe("a-commencer");
    expect(receptionStage({}, false, true)).toBe("en-cours");
    expect(receptionStage({}, true, false)).toBe("a-transmettre");
    expect(receptionStage({ reception_waived_at: at }, false, false)).toBe("a-transmettre");
    expect(receptionStage({ reception_waived_at: at, sent_to_workshop_at: at }, false, false)).toBe("terminee");
    // Transmis avant la règle, sans fiche ni dispense : la réception reste à faire.
    expect(receptionStage({ sent_to_workshop_at: at }, false, false)).toBe("a-commencer");
  });
});
