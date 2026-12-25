import { describe, expect, it } from "vitest";
import { categoryFor, mergeWork, proposeWork, splitWork, workPayload, type QuoteLine } from "@/lib/pilotage";

const cats = ["Débosselage", "Réparation carrosserie", "Remplacement de pièces", "Préparation peinture", "Peinture", "Remontage", "Intervention mécanique", "Pare-brise", "Nettoyage", "Diagnostic", "Démontage"];
const line = (n: number, label: string, p: Partial<QuoteLine> = {}): QuoteLine => ({ quote_id: "q", number: "D-1", line: n, type: "travail", kind: "T1", label, qty: 1, minutes: 60, task_id: null, ...p });

describe("du devis aux interventions", () => {
  it("propose une catégorie selon le travail, modifiable ensuite", () => {
    const of = (label: string, kind = "T1") => categoryFor({ label, kind }, cats);
    expect(of("Peindre le capot")).toBe("Peinture");
    expect(of("Capot", "Peinture")).toBe("Peinture");
    expect(of("Préparation du capot", "Peinture")).toBe("Préparation peinture");
    expect(of("Débosseler l’aile")).toBe("Débosselage");
    expect(of("Dépose et repose pare-chocs")).toBe("Remplacement de pièces");
    expect(of("Plaquettes de frein")).toBe("Intervention mécanique");
    expect(of("Divers")).toBe("Réparation carrosserie");
    expect(categoryFor({ label: "Divers", kind: "T1" }, ["Autre"])).toBe("Autre");
  });
  it("une proposition par ligne non prévue, ordonnée, sans technicien", () => {
    const items = proposeWork([line(0, "Peindre l’aile", { minutes: 180 }), line(1, "Débosseler l’aile"), line(2, "Aile", { type: "piece" }), line(3, "Remontage", { task_id: "t" })], cats);
    expect(items.map((x) => [x.title, x.assignee_id, x.after])).toEqual([["Débosseler l’aile", "", ""], ["Peindre l’aile", "", "q-1"]]);
    expect(workPayload(items)).toEqual([
      { title: "Débosseler l’aile", description: "", category: "Débosselage", planned_minutes: 60, lines: [{ quote_id: "q", line: 1 }] },
      { title: "Peindre l’aile", description: "", category: "Peinture", planned_minutes: 180, lines: [{ quote_id: "q", line: 0 }], after: 1 },
    ]);
  });
  it("regroupe, sépare, décoche et rattache sans perdre de ligne", () => {
    const items = proposeWork([line(0, "Débosseler l’aile"), line(1, "Préparation"), line(2, "Peindre l’aile")], cats);
    const merged = mergeWork(items, "q-1", "q-2");
    expect(merged.map((x) => [x.key, x.lines.length, x.minutes, x.after])).toEqual([["q-0", 1, 60, ""], ["q-2", 2, 120, ""]]);
    expect(splitWork(merged, "q-2", cats).flatMap((x) => x.lines.map((l) => l.line)).sort()).toEqual([0, 1, 2]);
    expect(workPayload(items.map((x, i) => ({ ...x, on: i !== 0 })))).toHaveLength(2);
    expect(workPayload(items.map((x, i) => ({ ...x, on: i === 1 })))[0]).not.toHaveProperty("after");
    expect(workPayload([{ ...items[0]!, task_id: "t" }])).toEqual([{ task_id: "t", lines: [{ quote_id: "q", line: 0 }] }]);
  });
});
