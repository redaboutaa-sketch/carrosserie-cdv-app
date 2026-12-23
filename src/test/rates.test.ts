import { describe, expect, it } from "vitest";
import {
  applicableRates,
  audienceForCustomerKind,
  currentVersions,
  makeRateDemo,
  rateDemo,
  repriceLines,
  type RateInput,
} from "@/lib/rates";

const base = makeRateDemo();
const change = (p: Partial<RateInput>): RateInput => ({
  service_key: "T1",
  label: "Main-d’œuvre T1",
  pricing: "Horaire",
  category: "Carrosserie",
  price: 95,
  vat_rate: 20,
  audience: "Tous",
  active: true,
  effective_from: "2026-12-19",
  ...p,
});
const price = (rows: ReturnType<typeof makeRateDemo>, day: string, audience: Parameters<typeof applicableRates>[2], key = "T1") =>
  applicableRates(rows, day, audience).find((r) => r.service_key === key)?.price;

describe("grille tarifaire", () => {
  it("propose les tarifs initiaux : T1 95 €, T2 105 €, T3 105 €, peinture 85 €, ingrédients 75 € par heure", () => {
    const rates = applicableRates(base, "2026-12-19", "Particulier");
    expect(Object.fromEntries(rates.map((r) => [r.service_key, r.price]))).toEqual({
      T1: 95, T2: 105, T3: 105, Peinture: 85, Ingrédients: 75,
    });
    expect(rates.every((r) => r.pricing === "Horaire")).toBe(true);
  });
  it("applique un nouveau tarif seulement à partir de sa date d’entrée en vigueur", () => {
    const rows = rateDemo(base, change({ price: 99, effective_from: "2027-01-01" }), "2026-12-19T10:00:00Z", "u1");
    expect(price(rows, "2026-12-31", "Particulier")).toBe(95);
    expect(price(rows, "2027-01-01", "Particulier")).toBe(99);
  });
  it("conserve chaque version avec son auteur dans l’historique", () => {
    const rows = rateDemo(base, change({ price: 99 }), "2026-12-19T10:00:00Z", "u1");
    expect(rows).toHaveLength(base.length + 1);
    expect(rows[0]).toMatchObject({ price: 99, created_by: "u1", created_at: "2026-12-19T10:00:00Z" });
    expect(rows.find((r) => r.id === "rate-T1")!.price).toBe(95);
  });
  it("applique un tarif spécifique aux assurances sans changer celui des autres clients", () => {
    const rows = rateDemo(base, change({ price: 88, audience: "Assurance" }), "2026-12-19T10:00:00Z", "u1");
    expect(price(rows, "2026-12-19", "Assurance")).toBe(88);
    expect(price(rows, "2026-12-19", "Particulier")).toBe(95);
    expect(price(rows, "2026-12-19", "Professionnel")).toBe(95);
  });
  it("ne propose plus une prestation désactivée", () => {
    const rows = rateDemo(base, change({ active: false }), "2026-12-19T10:00:00Z", "u1");
    expect(price(rows, "2026-12-19", "Particulier")).toBeUndefined();
    expect(currentVersions(rows, "2026-12-19").find((r) => r.service_key === "T1")!.active).toBe(false);
  });
  it("ajoute une prestation forfaitaire avec sa TVA", () => {
    const rows = rateDemo(base, change({ service_key: null, label: "Forfait lavage", pricing: "Forfait", price: 40, vat_rate: 10 }), "2026-12-19T10:00:00Z", "u1");
    const added = applicableRates(rows, "2026-12-19", "Particulier").find((r) => r.label === "Forfait lavage");
    expect(added).toMatchObject({ pricing: "Forfait", price: 40, vat_rate: 10 });
  });
  it("refuse un tarif négatif, une TVA hors limites ou un nom vide", () => {
    expect(() => rateDemo(base, change({ price: -1 }), "n", "u")).toThrow("Tarif HT invalide");
    expect(() => rateDemo(base, change({ vat_rate: 120 }), "n", "u")).toThrow("TVA");
    expect(() => rateDemo(base, change({ label: " " }), "n", "u")).toThrow("nom de la prestation");
  });
  it("ne modifie jamais les lignes d’un devis déjà chiffré dont le prix a été saisi", () => {
    const before = applicableRates(base, "2026-12-19", "Particulier");
    const after = applicableRates(rateDemo(base, change({ price: 88, audience: "Assurance" }), "2026-12-19T10:00:00Z", "u1"), "2026-12-19", "Assurance");
    const lines = [
      { kind: "T1", label: "Main-d’œuvre T1", qty: 2, unit_price: 95 },
      { kind: "T1", label: "Main-d’œuvre T1 négociée", qty: 1, unit_price: 90 },
      { kind: "Pièce", label: "Aile avant", qty: 1, unit_price: 210 },
    ];
    expect(repriceLines(lines, before, after).map((l) => l.unit_price)).toEqual([88, 90, 210]);
  });
  it("associe la clientèle de la fiche client à sa grille", () => {
    expect(audienceForCustomerKind("Assurance")).toBe("Assurance");
    expect(audienceForCustomerKind("Flotte")).toBe("Professionnel");
    expect(audienceForCustomerKind(undefined)).toBe("Particulier");
  });
});
