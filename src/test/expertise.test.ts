import { describe, expect, it } from "vitest";
import { compareReports, compareWithRates, demoExpertise, expertiseIssues, expertiseQuoteLines, expertiseSchema } from "@/lib/expertise";
import { documentModel, documentSections } from "@/lib/quotes";
import { createDocument } from "@/lib/quote-pdf";
import { makeRateDemo } from "@/lib/rates";
import { roleChangeRefusal, transferAdmin } from "@/lib/team";

const rates = makeRateDemo();
const complete = () => {
  const r = demoExpertise();
  r.lines[1] = { ...r.lines[1]!, unit_price: 180, total: 180, uncertain: false };
  return r;
};

describe("import d’un rapport d’expertise", () => {
  it("signale les données manquantes ou incertaines et n’invente aucun montant", () => {
    const r = demoExpertise();
    const issues = expertiseIssues(r);
    expect(issues.some((x) => x.includes("Optique avant gauche") && x.includes("prix unitaire manquant"))).toBe(true);
    expect(issues.some((x) => x.includes("lecture incertaine"))).toBe(true);
    expect(() => expertiseQuoteLines(r, "expert", rates, 20)).toThrow("Prix à compléter pour « Optique avant gauche »");
    // Une lecture vide de l’IA donne des champs nuls, jamais des valeurs par défaut chiffrées.
    const blank = expertiseSchema.parse({ lines: [{ label: "Capot" }] });
    expect(blank.lines[0]).toMatchObject({ qty: null, unit_price: null, total: null });
    expect(blank.deductible).toBeNull();
  });
  it("signale un total de ligne incohérent et un écart avec le total du rapport", () => {
    const r = complete();
    r.lines[0] = { ...r.lines[0]!, total: 300 };
    r.total_ht = 2000;
    const issues = expertiseIssues(r);
    expect(issues.some((x) => x.includes("ne donne pas"))).toBe(true);
    expect(issues.some((x) => x.includes("diffère du total HT du rapport"))).toBe(true);
  });
  it("reprend les tarifs de l’expert ou applique les tarifs internes", () => {
    const r = complete();
    const expert = expertiseQuoteLines(r, "expert", rates, 20);
    expect(expert.find((l) => l.kind === "T1")).toMatchObject({ qty: 2.5, unit_price: 90 });
    const internal = expertiseQuoteLines(r, "interne", rates, 20);
    expect(internal.find((l) => l.kind === "T1")).toMatchObject({ qty: 2.5, unit_price: 95 });
    expect(internal.find((l) => l.kind === "Ingrédients")).toMatchObject({ unit_price: 75 });
    // Les pièces gardent le prix du rapport dans les deux cas.
    expect(internal.find((l) => l.label.includes("Pare-chocs avant"))).toMatchObject({ kind: "Pièce", unit_price: 320 });
    expect(() => expertiseQuoteLines(r, "interne", [], 20)).toThrow("Aucun tarif interne « T1 »");
  });
  it("compare le chiffrage de l’expert aux tarifs internes", () => {
    const c = compareWithRates(complete(), rates);
    expect(c.rows.find((x) => x.category === "T1")).toMatchObject({ hours: 2.5, expert_rate: 90, internal_rate: 95, expert: 225, internal: 237.5, diff: 12.5 });
    // T1 +12,50 ; T2 1,5 h × (105 − 100) ; peinture 3 h × (85 − 80) ; ingrédients 3 h × (75 − 70)
    expect(c.diff).toBe(50);
  });
  it("compte une remise en négatif", () => {
    const r = complete();
    r.lines.push({ category: "Remise", operation: "", reference: "", label: "Vétusté", qty: null, unit_price: null, total: 40, uncertain: false });
    expect(expertiseQuoteLines(r, "expert", rates, 20).at(-1)).toMatchObject({ kind: "Remise", qty: 1, unit_price: -40 });
  });
  it("compare un rapport complémentaire au rapport initial", () => {
    const before = complete();
    const after = complete();
    after.lines.push({ category: "Pièce", operation: "Remplacement", reference: "FICTIF-003", label: "Support", qty: 1, unit_price: 45, total: 45, uncertain: false });
    after.lines[2] = { ...after.lines[2]!, qty: 3, total: 270 };
    after.lines.splice(3, 1);
    const d = compareReports(before, after);
    expect(d.added.map((l) => l.reference)).toEqual(["FICTIF-003"]);
    expect(d.removed.map((l) => l.label)).toEqual(["Redressage aile avant gauche"]);
    expect(d.changed).toHaveLength(1);
    expect(d.diff_ht).toBe(-60); // +45 +45 −150
  });
});

describe("modèles de document", () => {
  const body = [
    { kind: "Pièce", label: "Pare-chocs", qty: 1, unit_price: 320 },
    { kind: "T1", label: "Main-d’œuvre T1", qty: 2, unit_price: 95 },
    { kind: "Peinture", label: "Main-d’œuvre peinture", qty: 3, unit_price: 85 },
    { kind: "Remise", label: "Remise", qty: 1, unit_price: -20 },
  ];
  it("choisit le modèle d’après les lignes, sauf choix explicite", () => {
    expect(documentModel(body)).toBe("carrosserie");
    expect(documentModel([{ kind: "Pièce", label: "Pare-brise · OEM 123" }])).toBe("pare-brise");
    expect(documentModel([{ kind: "Autre", label: "Vidange" }])).toBe("mecanique");
    expect(documentModel(body, "mecanique")).toBe("mecanique");
  });
  it("regroupe les lignes par rubrique avec leur sous-total", () => {
    expect(documentSections(body, "carrosserie").map((x) => [x.title, x.ht])).toEqual([
      ["Main-d’œuvre carrosserie", 190],
      ["Peinture", 255],
      ["Pièces", 320],
      ["Remise", -20],
    ]);
  });
  it("imprime le modèle et ses rubriques sans changer les totaux", async () => {
    const pdf = await createDocument({ type: "Devis", number: "D-TEST", date: "2026-12-23T10:00:00Z", customer_name: "Client fictif", customer_address: "", customer_email: "", vehicle: "Test · TEST-123", lines: body, vat_rate: 20 });
    const out = pdf.output();
    expect(out).toContain("CARROSSERIE");
    expect(out).toContain("PEINTURE");
    expect(out).toContain("894,00"); // (745 HT) × 1,2
    const glass = await createDocument({ type: "Facture", number: "F-TEST", date: "2026-12-23T10:00:00Z", customer_name: "Client fictif", customer_address: "", customer_email: "", vehicle: "Test · TEST-123", lines: body, vat_rate: 20, template: "pare-brise" });
    expect(glass.output()).toContain("PARE-BRISE");
    expect(glass.output()).toContain("894,00");
    // Trois rubriques, l’assurance et les mentions tiennent sur une seule page.
    const insured = await createDocument({ type: "Devis", number: "D-TEST", date: "2026-12-23T10:00:00Z", customer_name: "Client fictif", customer_address: "", customer_email: "", vehicle: "Test · TEST-123", lines: [...body, ...body.slice(0, 2)], vat_rate: 20, insurance: { name: "Assurance fictive", claim_number: "SIN-TEST", deductible: 150, covered: 0 } });
    expect(insured.getNumberOfPages()).toBe(1);
  });
});

describe("changement d’administrateur", () => {
  const base = { actor: "b", actorRole: "responsable" as const, primary: "a" };
  it("protège l’administrateur principal et le rôle Responsable", () => {
    expect(roleChangeRefusal({ ...base, target: "a", targetRole: "responsable", next: "accueil" })).toContain("administrateur principal");
    expect(roleChangeRefusal({ ...base, target: "c", targetRole: "accueil", next: "responsable" })).toContain("Seul l’administrateur principal");
    expect(roleChangeRefusal({ ...base, target: "c", targetRole: "accueil", next: "technicien" })).toBeNull();
    expect(roleChangeRefusal({ ...base, actor: "a", target: "a", targetRole: "responsable", next: "accueil" })).toContain("votre propre rôle");
    expect(roleChangeRefusal({ ...base, actor: "a", target: "b", targetRole: "responsable", next: "accueil" })).toBeNull();
  });
  it("transmet l’administration sans jamais laisser l’atelier sans administrateur", () => {
    const roles = { a: "responsable", c: "accueil" } as const;
    const kept = transferAdmin(roles, { actor: "a", target: "c", keep: true, primary: "a", confirmed: true });
    expect(kept).toEqual({ roles: { a: "responsable", c: "responsable" }, primary: "c" });
    const left = transferAdmin(roles, { actor: "a", target: "c", keep: false, primary: "a", confirmed: true });
    expect(left.roles).toEqual({ a: "accueil", c: "responsable" });
    expect(Object.values(left.roles)).toContain("responsable");
    expect(() => transferAdmin(roles, { actor: "a", target: "c", keep: false, primary: "a", confirmed: false })).toThrow("confirmer son adresse e-mail");
    expect(() => transferAdmin(roles, { actor: "a", target: "a", keep: true, primary: "a", confirmed: true })).toThrow("autre collaborateur");
    expect(() => transferAdmin({ ...roles, b: "responsable" }, { actor: "b", target: "c", keep: true, primary: "a", confirmed: true })).toThrow("administrateur principal");
  });
});
