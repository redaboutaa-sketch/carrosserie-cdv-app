import type { QuoteLine } from "./quotes";
import type { ServiceRate } from "./rates";

/** Assistants de devis : ils ne font que préparer des lignes, toutes modifiables ensuite dans le devis. */
export type HourlyChoice = { kind: string; label: string; price: number; vat_rate: number };
export type PartEntry = { label: string; qty: number; cost: number | null; price: number; vat_rate?: number };
export const glazingTypes = ["Pare-brise", "Lunette arrière", "Vitre latérale", "Toit vitré"] as const;
export const windshieldExtras = [
  "Kit de collage",
  "Joints et accessoires",
  "Capteur de pluie",
  "Caméra",
  "Calibrage ADAS",
  "Réparation d’impact",
  "Autres fournitures",
] as const;
export type ExtraEntry = { label: string; price: number; kind?: string; vat_rate?: number };

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, " ").toLowerCase().trim();
/** Tarif de la grille dont le nom contient le libellé, en préférant l’activité demandée ; aucun prix n’est inventé. */
export function findRateByLabel(rates: ServiceRate[], label: string, category: string): ServiceRate | undefined {
  const hits = rates.filter((r) => plain(r.label).includes(plain(label)));
  return hits.find((r) => r.category === category) ?? hits[0];
}
/** Tarifs horaires proposés pour une activité : ceux de l’activité d’abord, puis les autres. */
export function hourlyRatesFor(rates: ServiceRate[], category: string): ServiceRate[] {
  const hourly = rates.filter((r) => r.pricing === "Horaire");
  return [...hourly.filter((r) => r.category === category), ...hourly.filter((r) => r.category !== category)];
}

function partLine(p: PartEntry, vat: number): QuoteLine {
  if (!(p.qty > 0) || !(p.price >= 0)) throw Error(`Quantité ou prix de vente invalide pour « ${p.label} »`);
  if (p.cost !== null && !(p.cost >= 0)) throw Error(`Prix d’achat invalide pour « ${p.label} »`);
  return {
    kind: "Pièce",
    label: p.label.trim(),
    qty: p.qty,
    unit_price: p.price,
    vat_rate: p.vat_rate ?? vat,
    ...(p.cost !== null ? { cost: p.cost } : {}),
  };
}
function laborLine(hours: number, rate: HourlyChoice | null, detail: string): QuoteLine[] {
  if (!(hours > 0)) return [];
  if (!rate || !(rate.price > 0)) throw Error("Renseignez le tarif horaire de la main-d’œuvre");
  return [{ kind: rate.kind, label: detail.trim() ? `${rate.label} · ${detail.trim()}` : rate.label, qty: hours, unit_price: rate.price, vat_rate: rate.vat_rate }];
}
const discountLine = (amount: number, vat: number): QuoteLine[] =>
  amount > 0 ? [{ kind: "Remise", label: "Remise", qty: 1, unit_price: -amount, vat_rate: vat }] : [];

export function mechanicLines(i: {
  nature: string;
  hours: number;
  rate: HourlyChoice | null;
  parts: PartEntry[];
  supplies: number;
  discount: number;
  vat_rate: number;
}): QuoteLine[] {
  const lines: QuoteLine[] = [
    ...laborLine(i.hours, i.rate, i.nature),
    ...i.parts.filter((p) => p.label.trim()).map((p) => partLine(p, i.vat_rate)),
  ];
  if (i.supplies > 0) lines.push({ kind: "Autre", label: "Fournitures et consommables", qty: 1, unit_price: i.supplies, vat_rate: i.vat_rate });
  if (!lines.length) throw Error("Renseignez au moins la main-d’œuvre, une pièce ou des fournitures");
  return [...lines, ...discountLine(i.discount, i.vat_rate)];
}

export function windshieldLines(i: {
  glazing: string;
  brand: string;
  oem: string;
  aftermarket: string;
  cost: number | null;
  price: number;
  hours: number;
  rate: HourlyChoice | null;
  extras: ExtraEntry[];
  vat_rate: number;
}): QuoteLine[] {
  const lines: QuoteLine[] = [];
  if (i.price > 0) {
    const label = [i.glazing, i.brand.trim(), i.oem.trim() && `OEM ${i.oem.trim()}`, i.aftermarket.trim() && `Réf. ${i.aftermarket.trim()}`]
      .filter(Boolean)
      .join(" · ");
    lines.push(partLine({ label, qty: 1, cost: i.cost, price: i.price }, i.vat_rate));
  }
  lines.push(...laborLine(i.hours, i.rate, ""));
  for (const e of i.extras) {
    if (!(e.price > 0)) continue;
    lines.push({ kind: e.kind ?? "Autre", label: e.label, qty: 1, unit_price: e.price, vat_rate: e.vat_rate ?? i.vat_rate });
  }
  if (!lines.length) throw Error("Renseignez au moins le vitrage, la main-d’œuvre ou une prestation");
  return lines;
}

/** Temps de carrosserie saisis par prestation horaire ; chaque ligne reprend le tarif de la grille. */
export function bodyworkLines(rates: ServiceRate[], hours: Record<string, number>, discount = 0): QuoteLine[] {
  const lines: QuoteLine[] = [];
  for (const r of rates) {
    const qty = hours[r.service_key] ?? 0;
    if (qty > 0) lines.push({ kind: r.service_key, label: r.label, qty, unit_price: r.price, vat_rate: r.vat_rate });
  }
  if (!lines.length) throw Error("Renseignez au moins un temps de main-d’œuvre");
  return [...lines, ...discountLine(discount, lines[0]?.vat_rate ?? 20)];
}
/** Marge interne des pièces dont le prix d’achat est connu ; jamais imprimée. */
export function partsMargin(lines: QuoteLine[]) {
  let sale = 0, cost = 0, known = 0;
  for (const l of lines) {
    if (l.cost === undefined) continue;
    known += 1;
    sale += l.qty * l.unit_price;
    cost += l.qty * l.cost;
  }
  const margin = Math.round((sale - cost) * 100) / 100;
  return { known, margin, rate: sale > 0 ? Math.round((margin / sale) * 1000) / 10 : 0 };
}
