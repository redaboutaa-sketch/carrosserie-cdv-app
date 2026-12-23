import { z } from "zod";
import { lineTotal, type QuoteLine } from "./quotes";
import type { ServiceRate } from "./rates";

/**
 * Rapport d’expertise importé : tout montant ou temps absent du document reste `null`,
 * il n’est jamais déduit ni inventé. L’administrateur le complète avant de générer un document.
 */
export const expertiseCategories = ["T1", "T2", "T3", "Peinture", "Ingrédients", "Pièce", "Autre", "Remise"] as const;
export type ExpertiseCategory = (typeof expertiseCategories)[number];
export const laborCategories: readonly ExpertiseCategory[] = ["T1", "T2", "T3", "Peinture", "Ingrédients"];
export const isLabor = (c: string) => laborCategories.includes(c as ExpertiseCategory);

const text = z.string().catch("");
const amount = z.number().finite().nullable().catch(null);
export const expertiseLineSchema = z.object({
  category: z.enum(expertiseCategories).catch("Autre"),
  /** Remplacement, Réparation, Peinture… tel qu’indiqué par l’expert. */
  operation: text,
  reference: text,
  label: text,
  /** Heures pour la main-d’œuvre, quantité pour les pièces. */
  qty: amount,
  unit_price: amount,
  total: amount,
  uncertain: z.boolean().catch(false),
});
export type ExpertiseLine = z.infer<typeof expertiseLineSchema>;
export const expertiseSchema = z.object({
  customer_name: text,
  customer_address: text,
  customer_phone: text,
  customer_email: text,
  plate: text,
  brand: text,
  model: text,
  vin: text,
  mileage: amount,
  insurer: text,
  claim_number: text,
  expert: text,
  report_number: text,
  report_date: text,
  deductible: amount,
  vat_rate: amount,
  total_ht: amount,
  total_ttc: amount,
  lines: z.array(expertiseLineSchema).max(400).catch([]),
  warnings: z.array(z.string()).max(50).catch([]),
});
export type ExpertiseReport = z.infer<typeof expertiseSchema>;
export type SavedExpertise = {
  id: string;
  case_id: string;
  kind: "Initial" | "Complémentaire";
  file_path: string;
  file_name: string;
  data: ExpertiseReport;
  created_at: string;
};
export const emptyExpertiseLine: ExpertiseLine = {
  category: "Pièce",
  operation: "",
  reference: "",
  label: "",
  qty: null,
  unit_price: null,
  total: null,
  uncertain: false,
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const eur = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const name = (l: ExpertiseLine) => l.label.trim() || l.reference.trim() || "sans désignation";

/**
 * Montant HT d’une ligne : le total lu sur le rapport, sinon quantité × prix quand les deux sont connus.
 * Une remise est toujours comptée en négatif.
 */
export function expertiseAmount(l: ExpertiseLine): number | null {
  const raw = l.total ?? (l.qty !== null && l.unit_price !== null ? lineTotal({ qty: l.qty, unit_price: l.unit_price }) : null);
  if (raw === null) return null;
  return l.category === "Remise" ? -Math.abs(raw) : raw;
}

/** Données manquantes, incertaines ou incohérentes, à corriger avant de générer un document. */
export function expertiseIssues(r: ExpertiseReport): string[] {
  const issues: string[] = [];
  if (!r.lines.length) issues.push("Aucune ligne chiffrée n’a été trouvée dans le rapport.");
  for (const l of r.lines) {
    const what = isLabor(l.category) ? "temps" : "quantité";
    if (l.category === "Remise") {
      if (expertiseAmount(l) === null) issues.push(`« ${name(l)} » : montant de la remise manquant.`);
    } else {
      if (l.qty === null) issues.push(`« ${name(l)} » : ${what} manquant${what === "quantité" ? "e" : ""}.`);
      if (l.unit_price === null && (l.total === null || l.qty === null))
        issues.push(`« ${name(l)} » : ${isLabor(l.category) ? "tarif horaire" : "prix unitaire"} manquant.`);
      if (l.qty !== null && l.unit_price !== null && l.total !== null && Math.abs(lineTotal({ qty: l.qty, unit_price: l.unit_price }) - l.total) > 0.05)
        issues.push(`« ${name(l)} » : ${String(l.qty).replace(".", ",")} × ${eur(l.unit_price)} ne donne pas ${eur(l.total)}.`);
    }
    if (!l.label.trim()) issues.push("Une ligne n’a pas de désignation.");
    if (l.uncertain) issues.push(`« ${name(l)} » : lecture incertaine, à vérifier sur le rapport.`);
  }
  const amounts = r.lines.map(expertiseAmount);
  if (r.total_ht === null) issues.push("Total HT non trouvé dans le rapport.");
  else if (amounts.length && amounts.every((a) => a !== null)) {
    const sum = round2(amounts.reduce<number>((s, a) => s + (a ?? 0), 0));
    if (Math.abs(sum - r.total_ht) > 0.05) issues.push(`Le total des lignes (${eur(sum)}) diffère du total HT du rapport (${eur(r.total_ht)}).`);
  }
  if (r.total_ht !== null && r.total_ttc !== null && r.vat_rate !== null && Math.abs(round2(r.total_ht * (1 + r.vat_rate / 100)) - r.total_ttc) > 0.05)
    issues.push(`Le total TTC du rapport (${eur(r.total_ttc)}) ne correspond pas au total HT et à la TVA de ${String(r.vat_rate).replace(".", ",")} %.`);
  if (!r.claim_number.trim()) issues.push("Numéro de sinistre non trouvé dans le rapport.");
  if (r.deductible === null) issues.push("Franchise non trouvée dans le rapport.");
  return [...issues, ...r.warnings.map((w) => w.trim()).filter(Boolean)];
}

const internalRate = (rates: ServiceRate[], category: string) =>
  rates.find((r) => r.service_key === category && r.pricing === "Horaire");

/** Chiffrage de l’expert comparé aux tarifs horaires internes en vigueur, par type de main-d’œuvre. */
export function compareWithRates(r: ExpertiseReport, rates: ServiceRate[]) {
  const rows = laborCategories
    .map((category) => {
      const lines = r.lines.filter((l) => l.category === category && l.qty !== null);
      const hours = round2(lines.reduce((s, l) => s + (l.qty ?? 0), 0));
      const known = lines.every((l) => expertiseAmount(l) !== null);
      const expert = known ? round2(lines.reduce((s, l) => s + (expertiseAmount(l) ?? 0), 0)) : null;
      const rate = internalRate(rates, category);
      const internal = rate ? round2(lines.reduce((s, l) => s + lineTotal({ qty: l.qty ?? 0, unit_price: rate.price }), 0)) : null;
      return {
        category,
        hours,
        expert_rate: expert !== null && hours > 0 ? round2(expert / hours) : null,
        internal_rate: rate?.price ?? null,
        expert,
        internal,
        diff: expert !== null && internal !== null ? round2(internal - expert) : null,
      };
    })
    .filter((x) => x.hours > 0);
  const complete = rows.every((x) => x.diff !== null);
  return { rows, diff: complete ? round2(rows.reduce((s, x) => s + (x.diff ?? 0), 0)) : null };
}

/**
 * Lignes de devis ou de facture brouillon issues du rapport validé.
 * `expert` reprend les tarifs du rapport ; `interne` applique la grille de la carrosserie à la main-d’œuvre.
 */
export function expertiseQuoteLines(r: ExpertiseReport, mode: "expert" | "interne", rates: ServiceRate[], vat: number): QuoteLine[] {
  if (!r.lines.length) throw Error("Le rapport ne contient aucune ligne");
  const vat_rate = r.vat_rate ?? vat;
  return r.lines.map((l) => {
    const title = [l.operation.trim(), l.label.trim(), l.reference.trim() && `Réf. ${l.reference.trim()}`].filter(Boolean).join(" · ");
    if (!l.label.trim()) throw Error("Renseignez la désignation de chaque ligne");
    if (l.category === "Remise") {
      const a = expertiseAmount(l);
      if (a === null) throw Error(`Montant manquant pour la remise « ${name(l)} »`);
      return { kind: "Remise", label: title, qty: 1, unit_price: a, vat_rate };
    }
    const labor = isLabor(l.category);
    if (l.qty === null || !(l.qty > 0)) throw Error(`${labor ? "Temps" : "Quantité"} à compléter pour « ${name(l)} »`);
    const rate = labor ? internalRate(rates, l.category) : undefined;
    let price: number | null;
    if (labor && mode === "interne") {
      if (!rate) throw Error(`Aucun tarif interne « ${l.category} » dans la grille : ajoutez-le ou reprenez les tarifs du rapport`);
      price = rate.price;
    } else price = l.unit_price ?? (l.total !== null ? round2(l.total / l.qty) : null);
    if (price === null || !(price >= 0)) throw Error(`${labor ? "Tarif horaire" : "Prix"} à compléter pour « ${name(l)} »`);
    return { kind: labor ? (rate ? l.category : "Autre") : l.category, label: title, qty: l.qty, unit_price: price, vat_rate };
  });
}

const key = (l: ExpertiseLine) =>
  `${l.category}|${(l.reference.trim() || l.label).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim()}`;
/** Modifications d’un rapport complémentaire par rapport au rapport initial. */
export function compareReports(before: ExpertiseReport, after: ExpertiseReport) {
  const old = new Map(before.lines.map((l) => [key(l), l]));
  const next = new Map(after.lines.map((l) => [key(l), l]));
  const added = after.lines.filter((l) => !old.has(key(l)));
  const removed = before.lines.filter((l) => !next.has(key(l)));
  const changed = after.lines.flatMap((l) => {
    const b = old.get(key(l));
    return b && (b.qty !== l.qty || b.unit_price !== l.unit_price || expertiseAmount(b) !== expertiseAmount(l)) ? [{ before: b, after: l }] : [];
  });
  const sum = (r: ExpertiseReport) => {
    const a = r.lines.map(expertiseAmount);
    return r.total_ht ?? (a.every((x) => x !== null) ? round2(a.reduce<number>((s, x) => s + (x ?? 0), 0)) : null);
  };
  const a = sum(before),
    b = sum(after);
  return { added, removed, changed, before_ht: a, after_ht: b, diff_ht: a !== null && b !== null ? round2(b - a) : null };
}

/** Exemple entièrement fictif pour la démonstration : aucune lecture de document, aucun client réel. */
export function demoExpertise(complement = false): ExpertiseReport {
  const lines: ExpertiseLine[] = [
    { category: "Pièce", operation: "Remplacement", reference: "FICTIF-001", label: "Pare-chocs avant", qty: 1, unit_price: 320, total: 320, uncertain: false },
    { category: "Pièce", operation: "Remplacement", reference: "FICTIF-002", label: "Optique avant gauche", qty: 1, unit_price: null, total: null, uncertain: true },
    { category: "T1", operation: "Réparation", reference: "", label: "Dépose et repose", qty: 2.5, unit_price: 90, total: 225, uncertain: false },
    { category: "T2", operation: "Réparation", reference: "", label: "Redressage aile avant gauche", qty: 1.5, unit_price: 100, total: 150, uncertain: false },
    { category: "Peinture", operation: "Peinture", reference: "", label: "Peinture pare-chocs et aile", qty: 3, unit_price: 80, total: 240, uncertain: false },
    { category: "Ingrédients", operation: "Peinture", reference: "", label: "Ingrédients peinture", qty: 3, unit_price: 70, total: 210, uncertain: false },
  ];
  if (complement) lines.push({ category: "Pièce", operation: "Remplacement", reference: "FICTIF-003", label: "Support de pare-chocs", qty: 1, unit_price: 45, total: 45, uncertain: false });
  return {
    customer_name: "Client fictif",
    customer_address: "Adresse fictive de démonstration",
    customer_phone: "",
    customer_email: "",
    plate: "",
    brand: "",
    model: "",
    vin: "",
    mileage: null,
    insurer: "Assurance fictive",
    claim_number: "SIN-FICTIF-0001",
    expert: "Cabinet d’expertise fictif",
    report_number: complement ? "EXP-FICTIF-02" : "EXP-FICTIF-01",
    report_date: "",
    deductible: 150,
    vat_rate: 20,
    total_ht: null,
    total_ttc: null,
    lines,
    warnings: ["Exemple fictif de démonstration : aucun document n’a été lu."],
  };
}
