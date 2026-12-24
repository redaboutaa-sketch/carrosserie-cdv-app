import { z } from "zod";
import type { QuoteLine } from "./quotes";

/** Grille « Tarifs et prestations » : chaque modification ajoute une version datée, jamais d’écrasement. */
export const rateAudiences = ["Tous", "Particulier", "Professionnel", "Assurance"] as const;
export type RateAudience = (typeof rateAudiences)[number];
export const ratePricings = ["Horaire", "Forfait", "Unitaire"] as const;
export type RatePricing = (typeof ratePricings)[number];
export const pricingUnit = (pricing: string) => (pricing === "Horaire" ? "par heure" : pricing === "Unitaire" ? "l’unité" : "forfait");
/** Activité de la prestation : sert à proposer le bon tarif dans les assistants de devis. */
export const rateCategories = ["Carrosserie", "Mécanique", "Pare-brise", "Autre"] as const;
export type RateCategory = (typeof rateCategories)[number];
export const audienceLabels: Record<RateAudience, string> = {
  Tous: "Tous les clients",
  Particulier: "Particuliers",
  Professionnel: "Professionnels",
  Assurance: "Assurances",
};

export const rateSchema = z.object({
  service_key: z.string().nullable(),
  label: z.string().trim().min(1, "Renseignez le nom de la prestation").max(120),
  pricing: z.enum(ratePricings),
  category: z.enum(rateCategories),
  price: z.number("Tarif HT invalide").min(0, "Tarif HT invalide").max(1000000),
  vat_rate: z.number("Taux de TVA invalide").min(0, "Taux de TVA invalide").max(100, "Taux de TVA invalide"),
  audience: z.enum(rateAudiences),
  active: z.boolean(),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Renseignez la date d’entrée en vigueur"),
});
export type RateInput = z.infer<typeof rateSchema>;
export type ServiceRate = Omit<RateInput, "service_key"> & {
  id: string;
  service_key: string;
  created_by: string | null;
  created_at: string;
};

export function validateRate(input: RateInput): RateInput {
  const parsed = rateSchema.safeParse(input);
  if (!parsed.success) throw Error(parsed.error.issues[0]?.message ?? "Tarif invalide");
  return parsed.data;
}
export const isoDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const newer = (a: ServiceRate, b: ServiceRate) =>
  a.effective_from > b.effective_from ||
  (a.effective_from === b.effective_from && a.created_at > b.created_at);

/** Version en vigueur à la date donnée pour chaque couple prestation / clientèle. */
export function currentVersions(rows: ServiceRate[], day: string): ServiceRate[] {
  const best = new Map<string, ServiceRate>();
  for (const r of rows) {
    if (r.effective_from > day) continue;
    const k = `${r.service_key}|${r.audience}`;
    const b = best.get(k);
    if (!b || newer(r, b)) best.set(k, r);
  }
  return [...best.values()].sort(
    (a, b) => a.label.localeCompare(b.label, "fr") || a.audience.localeCompare(b.audience, "fr"),
  );
}
/** Versions enregistrées dont la date d’entrée en vigueur n’est pas encore atteinte. */
export const upcomingVersions = (rows: ServiceRate[], day: string) =>
  rows.filter((r) => r.effective_from > day).sort((a, b) => a.effective_from.localeCompare(b.effective_from));

/** Tarifs proposés dans un devis : le tarif spécifique actif de la clientèle, sinon le tarif général actif. */
export function applicableRates(rows: ServiceRate[], day: string, audience: RateAudience): ServiceRate[] {
  const current = currentVersions(rows, day);
  const keys = [...new Set(current.map((r) => r.service_key))];
  const out: ServiceRate[] = [];
  for (const key of keys) {
    const specific =
      audience === "Tous" ? undefined : current.find((r) => r.service_key === key && r.audience === audience && r.active);
    const general = current.find((r) => r.service_key === key && r.audience === "Tous" && r.active);
    const chosen = specific ?? general;
    if (chosen) out.push(chosen);
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, "fr"));
}
export function audienceForCustomerKind(kind: string | undefined): RateAudience {
  if (kind === "Assurance") return "Assurance";
  if (kind === "Professionnel" || kind === "Flotte") return "Professionnel";
  return "Particulier";
}
/** Ne réévalue que les lignes laissées au tarif proposé ; un prix saisi à la main est conservé. */
export function repriceLines(lines: QuoteLine[], before: ServiceRate[], after: ServiceRate[]): QuoteLine[] {
  return lines.map((l) => {
    const old = before.find((r) => r.service_key === l.kind);
    const next = after.find((r) => r.service_key === l.kind);
    if (!old || !next || l.unit_price !== old.price) return l;
    return { ...l, unit_price: next.price, label: l.label === old.label ? next.label : l.label };
  });
}

/** Démonstration uniquement : la grille réelle est lue dans Lovable Cloud. */
export function makeRateDemo(): ServiceRate[] {
  const seed: [string, string, number][] = [
    ["T1", "Main-d’œuvre T1", 95],
    ["T2", "Main-d’œuvre T2", 105],
    ["T3", "Main-d’œuvre T3", 105],
    ["Peinture", "Peinture", 85],
    ["Ingrédients", "Ingrédients peinture", 75],
  ];
  return seed.map(([service_key, label, price]) => ({
    id: `rate-${service_key}`,
    service_key,
    label,
    pricing: "Horaire",
    category: "Carrosserie",
    price,
    vat_rate: 20,
    audience: "Tous",
    active: true,
    effective_from: "2026-01-01",
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
  }));
}
export function rateDemo(rows: ServiceRate[], input: RateInput, now: string, author: string | null): ServiceRate[] {
  const p = validateRate(input);
  if (p.service_key && !rows.some((r) => r.service_key === p.service_key)) throw Error("Prestation introuvable");
  const service_key = p.service_key ?? `P-demo-${rows.length + 1}`;
  return [
    { ...p, price: Math.round(p.price * 100) / 100, service_key, id: `rate-${rows.length + 1}-${now}`, created_by: author, created_at: now },
    ...rows,
  ];
}
