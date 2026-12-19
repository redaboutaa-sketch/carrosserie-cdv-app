import type { Absence, Case, PlanningSettings, Task } from "./workshop";
import { lineTotal, totals, type Invoice, type Quote, type QuoteLine } from "./quotes";
import type { ServiceRate } from "./rates";
import type { StockMovement } from "./parts";
import { elapsedSeconds, openMinutes } from "./planning";

/**
 * Règles de rentabilité (réservées à la direction).
 * Marge directe = chiffre d’affaires facturé HT − coût de main-d’œuvre réel − coût d’achat des pièces consommées.
 * Le prévisionnel (devis acceptés non encore facturés) n’est jamais additionné au réalisé.
 */
export const paymentMethods = ["Carte", "Virement", "Chèque", "Espèces", "Assurance", "Autre"] as const;
export const objectiveMetrics = [
  { key: "revenue", label: "Chiffre d’affaires facturé HT", unit: "€" },
  { key: "margin", label: "Marge directe", unit: "€" },
  { key: "billed_hours", label: "Heures facturées", unit: "h" },
  { key: "occupancy", label: "Taux d’occupation", unit: "%" },
  { key: "vehicles", label: "Véhicules traités", unit: "" },
] as const;
export type ObjectiveMetric = (typeof objectiveMetrics)[number]["key"];
export type ObjectivePeriod = "month" | "year";

export type LaborCost = { id: string; person_id: string; hourly_cost: number; effective_from: string; created_by: string | null; created_at: string };
export type FixedCost = { id: string; label: string; monthly_amount: number; start_month: string; end_month: string | null; created_by: string | null; created_at: string };
export type Payment = { id: string; invoice_id: string; amount: number; paid_on: string; method: string; note: string; created_by: string | null; created_at: string };
export type Objective = { id: string; metric: ObjectiveMetric; period: ObjectivePeriod; period_start: string; target: number; created_by: string | null; created_at: string };

export type CaseFigures = {
  case_id: string; plate: string; vehicle: string; client: string; month: string | null;
  invoiced_ht: number; labor_ht: number; parts_ht: number; billed_hours: number;
  pending_ht: number; pending_hours: number;
  worked_seconds: number; planned_minutes: number; labor_cost: number;
  uncosted_seconds: number; untimed_tasks: number; parts_cost: number;
};
export type PersonFigures = { case_id: string; person_id: string; worked_seconds: number; cost: number; uncosted_seconds: number };
export type MonthFigures = { month: string; weekdays: number; accepted_ht: number; collected: number; vehicles: number; planned_minutes: number; absence_days: number };
export type Report = { cases: CaseFigures[]; people: PersonFigures[]; monthly: MonthFigures[]; technicians: number; receivable: number };
export const emptyReport: Report = { cases: [], people: [], monthly: [], technicians: 0, receivable: 0 };

export const round2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;
const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const monthOf = (day: string) => day.slice(0, 7);
export const monthStart = (month: string) => `${month}-01`;
export function monthEnd(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${pad(new Date(y ?? 1970, m ?? 1, 0).getDate())}`;
}
export function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let [y, m] = monthOf(from).split("-").map(Number) as [number, number];
  const last = monthOf(to);
  for (let i = 0; i < 60; i++) {
    const key = `${y}-${pad(m)}`;
    if (key > last) break;
    out.push(key);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}
export const monthLabel = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
};
export const monthShort = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, 1).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
};
export const hoursLabel = (hours: number) => `${hours.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h`;
export const percentLabel = (rate: number | null) => (rate === null ? "—" : `${rate.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`);

/** Coût horaire employeur en vigueur à une date : la version la plus récente dont la date d’effet est atteinte. */
export function laborRateAt(costs: LaborCost[], personId: string | null, day: string): number | null {
  let best: LaborCost | null = null;
  for (const c of costs) {
    if (c.person_id !== personId || c.effective_from > day) continue;
    if (!best || c.effective_from > best.effective_from || (c.effective_from === best.effective_from && c.created_at > best.created_at)) best = c;
  }
  return best ? best.hourly_cost : null;
}
/** Prestations de main-d’œuvre : tarifs horaires de la grille, hors ingrédients de peinture. */
export function laborKeys(rates: Pick<ServiceRate, "service_key" | "pricing">[]) {
  return new Set(rates.filter((r) => r.pricing === "Horaire" && r.service_key !== "Ingrédients").map((r) => r.service_key));
}
export function lineFigures(lines: QuoteLine[], keys: Set<string>) {
  let ht = 0, labor_ht = 0, parts_ht = 0, hours = 0;
  for (const l of lines) {
    const amount = lineTotal(l);
    ht += amount;
    if (keys.has(l.kind)) { labor_ht += amount; hours += l.qty; }
    else if (l.kind === "Pièce") parts_ht += amount;
  }
  return { ht: round2(ht), labor_ht: round2(labor_ht), parts_ht: round2(parts_ht), hours: round2(hours) };
}

export type ReportInput = {
  cases: Case[]; tasks: Task[]; invoices: Invoice[]; quotes: Quote[];
  movements: Pick<StockMovement, "case_id" | "kind" | "quantity" | "unit_price">[];
  payments: Payment[]; laborCosts: LaborCost[]; rates: Pick<ServiceRate, "service_key" | "pricing">[];
  absences: Absence[]; technicianIds: string[]; from: string; to: string; nowMs: number;
};
/** Même calcul que la fonction `profitability_report` de Lovable Cloud ; sert à la démonstration et aux tests. */
export function buildReport(i: ReportInput): Report {
  const keys = laborKeys(i.rates);
  const inPeriod = (day: string) => day >= i.from && day <= i.to;
  const rows = new Map<string, CaseFigures>();
  const row = (caseId: string) => {
    let r = rows.get(caseId);
    if (!r) {
      const c = i.cases.find((x) => x.id === caseId);
      r = {
        case_id: caseId, plate: c?.plate ?? "", vehicle: c ? `${c.brand} ${c.model}`.trim() : "", client: c?.client_name ?? "", month: null,
        invoiced_ht: 0, labor_ht: 0, parts_ht: 0, billed_hours: 0, pending_ht: 0, pending_hours: 0,
        worked_seconds: 0, planned_minutes: 0, labor_cost: 0, uncosted_seconds: 0, untimed_tasks: 0, parts_cost: 0,
      };
      rows.set(caseId, r);
    }
    return r;
  };
  for (const inv of i.invoices) {
    const day = localDay(inv.issued_at);
    if (!inPeriod(day)) continue;
    const f = lineFigures(inv.lines, keys);
    const r = row(inv.case_id);
    r.invoiced_ht = round2(r.invoiced_ht + f.ht);
    r.labor_ht = round2(r.labor_ht + f.labor_ht);
    r.parts_ht = round2(r.parts_ht + f.parts_ht);
    r.billed_hours = round2(r.billed_hours + f.hours);
    if (!r.month || monthOf(day) > r.month) r.month = monthOf(day);
  }
  for (const q of i.quotes) {
    if (q.status !== "Accepté") continue;
    const f = lineFigures(q.lines, keys);
    const r = row(q.case_id);
    r.pending_ht = round2(r.pending_ht + f.ht);
    r.pending_hours = round2(r.pending_hours + f.hours);
  }
  const people = new Map<string, PersonFigures>();
  for (const t of i.tasks) {
    const r = rows.get(t.case_id);
    if (!r) continue;
    const c = i.cases.find((x) => x.id === t.case_id);
    const secs = elapsedSeconds(t, i.nowMs);
    const rate = laborRateAt(i.laborCosts, t.assignee_id, t.planned_start ? localDay(t.planned_start) : (c?.entry_date ?? i.to));
    const cost = rate === null ? 0 : round2((secs * rate) / 3600);
    r.worked_seconds += secs;
    r.planned_minutes += t.planned_minutes;
    r.labor_cost = round2(r.labor_cost + cost);
    if (rate === null) r.uncosted_seconds += secs;
    if (t.status === "Terminée" && secs === 0) r.untimed_tasks += 1;
    if (t.assignee_id) {
      const key = `${t.case_id}|${t.assignee_id}`;
      const p = people.get(key) ?? { case_id: t.case_id, person_id: t.assignee_id, worked_seconds: 0, cost: 0, uncosted_seconds: 0 };
      p.worked_seconds += secs;
      p.cost = round2(p.cost + cost);
      if (rate === null) p.uncosted_seconds += secs;
      people.set(key, p);
    }
  }
  for (const m of i.movements) {
    const r = m.case_id ? rows.get(m.case_id) : undefined;
    if (r && m.kind === "consumption") r.parts_cost = round2(r.parts_cost - m.quantity * m.unit_price);
  }
  const monthly = monthsBetween(i.from, i.to).map((month): MonthFigures => {
    const inMonth = (day: string) => inPeriod(day) && monthOf(day) === month;
    let weekdays = 0, absence_days = 0;
    const [y, m] = month.split("-").map(Number);
    for (let d = new Date(y ?? 1970, (m ?? 1) - 1, 1); d.getMonth() === (m ?? 1) - 1; d.setDate(d.getDate() + 1)) {
      const day = `${month}-${pad(d.getDate())}`;
      if (!inPeriod(day) || d.getDay() === 0 || d.getDay() === 6) continue;
      weekdays += 1;
      absence_days += i.absences.filter((a) => i.technicianIds.includes(a.person_id) && a.start_date <= day && a.end_date >= day).length;
    }
    return {
      month, weekdays, absence_days,
      accepted_ht: round2(i.quotes.filter((q) => (q.status === "Accepté" || q.status === "Facturé") && q.accepted_at && inMonth(localDay(q.accepted_at)))
        .reduce((s, q) => s + totals(q.lines, 0).ht, 0)),
      collected: round2(i.payments.filter((p) => inMonth(p.paid_on)).reduce((s, p) => s + p.amount, 0)),
      vehicles: i.cases.filter((c) => c.returned_at && inMonth(localDay(c.returned_at))).length,
      planned_minutes: i.tasks.filter((t) => t.planned_start && inMonth(localDay(t.planned_start))).reduce((s, t) => s + t.planned_minutes, 0),
    };
  });
  const receivable = round2(
    i.invoices.reduce((s, inv) => s + totals(inv.lines, inv.vat_rate).ttc, 0) - i.payments.reduce((s, p) => s + p.amount, 0),
  );
  const cases = [...rows.values()].sort((a, b) => (b.month ?? "").localeCompare(a.month ?? "") || a.plate.localeCompare(b.plate));
  return { cases, people: [...people.values()], monthly, technicians: i.technicianIds.length, receivable };
}

export type CaseResult = { kind: "Réalisé" | "Prévisionnel"; revenue: number; cost: number; margin: number; rate: number | null; missing: string[] };
/** Résultat d’un dossier : réalisé s’il porte une facture sur la période, sinon prévisionnel sur ses devis acceptés. */
export function caseResult(r: CaseFigures): CaseResult {
  const realised = r.invoiced_ht > 0;
  const revenue = realised ? r.invoiced_ht : r.pending_ht;
  const cost = round2(r.labor_cost + r.parts_cost);
  const margin = round2(revenue - cost);
  const missing: string[] = [];
  if (r.uncosted_seconds > 0) missing.push("Coût horaire du salarié manquant");
  if (r.untimed_tasks > 0) missing.push("Temps non chronométré");
  else if (realised && r.labor_ht > 0 && r.worked_seconds === 0) missing.push("Aucun temps de travail enregistré");
  if (realised && r.parts_ht > 0 && r.parts_cost === 0) missing.push("Coût d’achat des pièces non enregistré");
  return { kind: realised ? "Réalisé" : "Prévisionnel", revenue, cost, margin, rate: revenue ? Math.round((margin / revenue) * 1000) / 10 : null, missing };
}
/** Charges fixes d’un mois : celles dont la période couvre ce mois. */
export function fixedCostsFor(costs: FixedCost[], month: string) {
  return round2(costs.filter((c) => monthOf(c.start_month) <= month && (!c.end_month || monthOf(c.end_month) >= month)).reduce((s, c) => s + c.monthly_amount, 0));
}
/** Taux d’occupation : minutes planifiées rapportées aux minutes d’ouverture des techniciens, hors absences. */
export function occupancyRate(monthly: MonthFigures[], technicians: number, settings: PlanningSettings) {
  const available = monthly.reduce((s, m) => s + Math.max(0, m.weekdays * technicians - m.absence_days), 0) * openMinutes(settings);
  const planned = monthly.reduce((s, m) => s + m.planned_minutes, 0);
  return available ? Math.round((planned / available) * 1000) / 10 : null;
}
export type Summary = ReturnType<typeof reportSummary>;
export function reportSummary(report: Report, fixed: FixedCost[], settings: PlanningSettings, months?: string[]) {
  const keep = months ? new Set(months) : null;
  const monthly = report.monthly.filter((m) => !keep || keep.has(m.month));
  const realised = report.cases.filter((r) => r.invoiced_ht > 0 && (!keep || (r.month !== null && keep.has(r.month))));
  const forecast = report.cases.filter((r) => r.invoiced_ht === 0 && r.pending_ht > 0);
  const sum = (rows: CaseFigures[], pick: (r: CaseFigures) => number) => round2(rows.reduce((s, r) => s + pick(r), 0));
  const invoiced = sum(realised, (r) => r.invoiced_ht);
  const labor_cost = sum(realised, (r) => r.labor_cost);
  const parts_cost = sum(realised, (r) => r.parts_cost);
  const margin = round2(invoiced - labor_cost - parts_cost);
  const fixed_costs = round2(monthly.reduce((s, m) => s + fixedCostsFor(fixed, m.month), 0));
  const pending = round2(report.cases.reduce((s, r) => s + r.pending_ht, 0));
  return {
    invoiced, labor_cost, parts_cost, margin,
    margin_rate: invoiced ? Math.round((margin / invoiced) * 1000) / 10 : null,
    fixed_costs, net: round2(margin - fixed_costs),
    accepted: round2(monthly.reduce((s, m) => s + m.accepted_ht, 0)),
    collected: round2(monthly.reduce((s, m) => s + m.collected, 0)),
    receivable: report.receivable,
    pending, pending_margin: round2(forecast.reduce((s, r) => s + caseResult(r).margin, 0)),
    billed_hours: sum(realised, (r) => r.billed_hours),
    worked_hours: Math.round(realised.reduce((s, r) => s + r.worked_seconds, 0) / 36) / 100,
    vehicles: monthly.reduce((s, m) => s + m.vehicles, 0),
    occupancy: occupancyRate(monthly, report.technicians, settings),
    invoiced_cases: realised.length,
    incomplete: realised.filter((r) => caseResult(r).missing.length > 0).length,
  };
}
export function monthlySeries(report: Report, fixed: FixedCost[]) {
  return report.monthly.map((m) => {
    const rows = report.cases.filter((r) => r.month === m.month && r.invoiced_ht > 0);
    const invoiced = round2(rows.reduce((s, r) => s + r.invoiced_ht, 0));
    const cost = round2(rows.reduce((s, r) => s + r.labor_cost + r.parts_cost, 0));
    return { month: m.month, label: monthLabel(m.month), short: monthShort(m.month), invoiced, accepted: m.accepted_ht, collected: m.collected, cost, margin: round2(invoiced - cost), fixed: fixedCostsFor(fixed, m.month) };
  });
}
export type PersonResult = { person_id: string; name: string; worked_hours: number; cost: number; billed_hours: number; revenue: number; margin: number; productivity: number | null; missing_cost: boolean };
/** Rentabilité par salarié sur les dossiers facturés : la main-d’œuvre facturée est répartie au prorata du temps passé. */
export function peopleSummary(report: Report, names: { id: string; display_name: string }[]): PersonResult[] {
  const byPerson = new Map<string, PersonResult>();
  for (const p of report.people) {
    const c = report.cases.find((r) => r.case_id === p.case_id);
    if (!c || c.invoiced_ht <= 0) continue;
    const share = c.worked_seconds > 0 ? p.worked_seconds / c.worked_seconds : 0;
    const r = byPerson.get(p.person_id) ?? {
      person_id: p.person_id, name: names.find((n) => n.id === p.person_id)?.display_name ?? "Collaborateur",
      worked_hours: 0, cost: 0, billed_hours: 0, revenue: 0, margin: 0, productivity: null, missing_cost: false,
    };
    r.worked_hours += p.worked_seconds / 3600;
    r.cost = round2(r.cost + p.cost);
    r.billed_hours += c.billed_hours * share;
    r.revenue = round2(r.revenue + c.labor_ht * share);
    if (p.uncosted_seconds > 0) r.missing_cost = true;
    byPerson.set(p.person_id, r);
  }
  return [...byPerson.values()].map((r) => ({
    ...r, worked_hours: round2(r.worked_hours), billed_hours: round2(r.billed_hours), margin: round2(r.revenue - r.cost),
    productivity: r.worked_hours > 0 ? Math.round((r.billed_hours / r.worked_hours) * 1000) / 10 : null,
  })).sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** Cible en vigueur : la dernière enregistrée pour cet indicateur et cette période. */
export function objectiveTarget(objectives: Objective[], metric: ObjectiveMetric, period: ObjectivePeriod, start: string) {
  let best: Objective | null = null;
  for (const o of objectives)
    if (o.metric === metric && o.period === period && o.period_start === start && (!best || o.created_at > best.created_at)) best = o;
  return best ? best.target : null;
}
export function objectiveProgress(actual: number | null, target: number | null) {
  if (target === null || target <= 0 || actual === null) return { rate: null, reached: false, remaining: null };
  return { rate: Math.round((actual / target) * 1000) / 10, reached: actual >= target, remaining: round2(Math.max(0, target - actual)) };
}
export function metricActual(s: Summary, metric: ObjectiveMetric): number | null {
  return metric === "revenue" ? s.invoiced : metric === "margin" ? s.margin : metric === "billed_hours" ? s.billed_hours : metric === "occupancy" ? s.occupancy : s.vehicles;
}
export function metricValueLabel(metric: ObjectiveMetric, value: number | null) {
  if (value === null) return "—";
  const unit = objectiveMetrics.find((m) => m.key === metric)?.unit ?? "";
  if (unit === "€") return value.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}${unit ? ` ${unit}` : ""}`;
}

const day = /^\d{4}-\d{2}-\d{2}$/;
export type ProfitPayload = Record<string, unknown>;
const num = (p: ProfitPayload, key: string) => (typeof p[key] === "number" ? (p[key] as number) : Number.NaN);
const str = (p: ProfitPayload, key: string) => (typeof p[key] === "string" ? (p[key] as string).trim() : "");
export function validateLaborCost(p: ProfitPayload) {
  if (!str(p, "person_id")) throw Error("Choisissez le salarié");
  const hourly_cost = num(p, "hourly_cost");
  if (!(hourly_cost >= 0 && hourly_cost <= 1000)) throw Error("Coût horaire invalide");
  if (!day.test(str(p, "effective_from"))) throw Error("Renseignez la date d’effet");
  return { person_id: str(p, "person_id"), hourly_cost: round2(hourly_cost), effective_from: str(p, "effective_from") };
}
export function validateFixedCost(p: ProfitPayload) {
  const label = str(p, "label");
  if (!label || label.length > 120) throw Error("Renseignez le libellé de la charge");
  const monthly_amount = num(p, "monthly_amount");
  if (!(monthly_amount >= 0 && monthly_amount <= 10000000)) throw Error("Montant mensuel invalide");
  const start_month = str(p, "start_month"), end_month = str(p, "end_month");
  if (!day.test(start_month)) throw Error("Renseignez le mois de début");
  if (end_month && (!day.test(end_month) || end_month < start_month)) throw Error("Le mois de fin précède le mois de début");
  return { label, monthly_amount: round2(monthly_amount), start_month, end_month: end_month || null };
}
/** Un règlement ne peut ni dépasser le reste dû TTC, ni corriger plus que ce qui a été réglé. */
export function validatePayment(p: ProfitPayload, ttc: number, alreadyPaid: number) {
  const amount = round2(num(p, "amount"));
  if (!Number.isFinite(amount) || amount === 0) throw Error("Montant du règlement invalide");
  if (!day.test(str(p, "paid_on"))) throw Error("Date du règlement invalide");
  if (!paymentMethods.includes(str(p, "method") as never)) throw Error("Mode de règlement invalide");
  if (round2(alreadyPaid + amount) > round2(ttc)) throw Error("Le total réglé dépasserait le montant TTC de la facture");
  if (round2(alreadyPaid + amount) < 0) throw Error("La correction dépasse le montant déjà réglé");
  return { invoice_id: str(p, "invoice_id"), amount, paid_on: str(p, "paid_on"), method: str(p, "method"), note: str(p, "note").slice(0, 300) };
}
export function validateObjective(p: ProfitPayload) {
  const metric = str(p, "metric") as ObjectiveMetric;
  if (!objectiveMetrics.some((m) => m.key === metric)) throw Error("Indicateur invalide");
  const period = str(p, "period") as ObjectivePeriod;
  if (period !== "month" && period !== "year") throw Error("Période invalide");
  const start = str(p, "period_start");
  if (!day.test(start)) throw Error("Renseignez la période");
  const target = num(p, "target");
  if (!(target >= 0 && target <= 1000000000)) throw Error("Cible invalide");
  return { metric, period, period_start: period === "year" ? `${start.slice(0, 4)}-01-01` : `${start.slice(0, 7)}-01`, target: round2(target) };
}
export const paidTotal = (payments: Payment[], invoiceId: string) => round2(payments.filter((p) => p.invoice_id === invoiceId).reduce((s, p) => s + p.amount, 0));

/** Démonstration : données entièrement fictives, jamais enregistrées. */
export type ProfitDemo = { laborCosts: LaborCost[]; fixedCosts: FixedCost[]; payments: Payment[]; objectives: Objective[]; invoices: Invoice[]; quotes: Quote[] };
export function makeProfitDemo(cases: Case[], tasks: Task[], now = new Date()): ProfitDemo {
  const iso = now.toISOString();
  const today = localDay(iso);
  const month = monthOf(today), year = today.slice(0, 4);
  const base = { created_by: null, created_at: `${year}-01-01T08:00:00Z` };
  const lines = (withPart: boolean): QuoteLine[] => [
    { kind: "T1", label: "Main-d’œuvre T1 · dépose et repose", qty: 2.5, unit_price: 95 },
    { kind: "Peinture", label: "Main-d’œuvre peinture", qty: 2, unit_price: 85 },
    { kind: "Ingrédients", label: "Ingrédients peinture", qty: 2, unit_price: 75 },
    ...(withPart ? [{ kind: "Pièce", label: "Pièce fictive", qty: 1, unit_price: 180 }] : []),
  ];
  const validated = cases.filter((c) => c.quote_validated_at);
  const done = validated.filter((c) => { const own = tasks.filter((t) => t.case_id === c.id); return own.length > 0 && own.every((t) => t.status === "Terminée"); });
  const doc = (c: Case, n: number) => ({
    case_id: c.id, customer_name: c.client_name, customer_email: "client.fictif@example.fr", customer_address: "Adresse fictive de démonstration",
    vehicle: `${c.brand} ${c.model} · ${c.plate}`, lines: lines(n % 2 === 0), vat_rate: 20,
  });
  const invoices: Invoice[] = done.map((c, n) => ({ ...doc(c, n), id: `profit-invoice-${n}`, number: `F-${year}-9${pad(n + 1)}`, quote_id: `profit-quote-done-${n}`, issued_at: iso }));
  const quotes: Quote[] = validated.filter((c) => !done.includes(c)).map((c, n) => ({
    ...doc(c, n + 1), id: `profit-quote-${n}`, number: `D-${year}-9${pad(n + 1)}`, status: "Accepté", accepted_at: iso, accepted_method: "Signature",
    accepted_by: "demo", accepted_proof_path: "", sent_at: null, sent_by: null, send_status: "", send_error: "", send_provider_id: "",
    send_attempted_at: null, send_attempt_id: null, send_origin: "", created_at: iso,
  }));
  const first = invoices[0];
  return {
    laborCosts: [
      { ...base, id: "labor-1", person_id: "person-1", hourly_cost: 32, effective_from: `${year}-01-01` },
      { ...base, id: "labor-2", person_id: "person-2", hourly_cost: 29.5, effective_from: `${year}-01-01` },
    ],
    fixedCosts: [
      { ...base, id: "fixed-1", label: "Loyer de l’atelier (fictif)", monthly_amount: 2400, start_month: `${month}-01`, end_month: null },
      { ...base, id: "fixed-2", label: "Assurances (fictif)", monthly_amount: 480, start_month: `${month}-01`, end_month: null },
    ],
    payments: first ? [{ ...base, id: "payment-1", invoice_id: first.id, amount: totals(first.lines, first.vat_rate).ttc, paid_on: today, method: "Carte", note: "Règlement fictif" }] : [],
    objectives: [
      { ...base, id: "objective-1", metric: "revenue", period: "month", period_start: `${month}-01`, target: 4000 },
      { ...base, id: "objective-2", metric: "vehicles", period: "month", period_start: `${month}-01`, target: 6 },
      { ...base, id: "objective-3", metric: "revenue", period: "year", period_start: `${year}-01-01`, target: 45000 },
    ],
    invoices, quotes,
  };
}
export type ProfitAction = "labor_cost" | "fixed_cost" | "fixed_cost_end" | "payment" | "objective";
export function profitDemoAction(s: ProfitDemo, action: ProfitAction, id: string | null, p: ProfitPayload, now: string, invoices: Invoice[]): ProfitDemo {
  const d: ProfitDemo = structuredClone(s);
  const meta = { created_by: "demo", created_at: now };
  if (action === "labor_cost") d.laborCosts.unshift({ ...validateLaborCost(p), ...meta, id: `labor-${now}` });
  else if (action === "fixed_cost") d.fixedCosts.unshift({ ...validateFixedCost(p), ...meta, id: `fixed-${now}` });
  else if (action === "fixed_cost_end") {
    const c = d.fixedCosts.find((x) => x.id === id);
    if (!c) throw Error("Charge introuvable");
    const end = str(p, "end_month");
    if (end && end < c.start_month) throw Error("Le mois de fin précède le mois de début");
    c.end_month = end || null;
  } else if (action === "payment") {
    const inv = invoices.find((x) => x.id === str(p, "invoice_id"));
    if (!inv) throw Error("Facture introuvable");
    d.payments.unshift({ ...validatePayment(p, totals(inv.lines, inv.vat_rate).ttc, paidTotal(d.payments, inv.id)), ...meta, id: `payment-${now}` });
  } else d.objectives.unshift({ ...validateObjective(p), ...meta, id: `objective-${now}` });
  return d;
}

/** Contenu des exports PDF et Excel : mêmes chiffres que l’écran. */
export type SheetCell = string | number | null;
export type ReportSheet = { sheet: string; rows: SheetCell[][] };
export function reportSheets(period: string, s: Summary, cases: CaseFigures[], people: PersonResult[], series: ReturnType<typeof monthlySeries>): ReportSheet[] {
  return [
    { sheet: "Synthèse", rows: [
      ["Rentabilité · Carrosserie de Vendeville", period],
      ["Chiffre d’affaires facturé HT", s.invoiced], ["Coût de main-d’œuvre", s.labor_cost], ["Coût des pièces consommées", s.parts_cost],
      ["Marge directe", s.margin], ["Taux de marge directe (%)", s.margin_rate], ["Charges fixes", s.fixed_costs], ["Résultat après charges fixes", s.net],
      ["Devis acceptés HT", s.accepted], ["Encaissé TTC", s.collected], ["Reste à encaisser TTC (toutes factures)", s.receivable],
      ["Prévisionnel à facturer HT", s.pending], ["Marge prévisionnelle", s.pending_margin],
      ["Heures facturées", s.billed_hours], ["Heures travaillées", s.worked_hours], ["Dossiers facturés", s.invoiced_cases], ["Dossiers aux données incomplètes", s.incomplete],
    ] },
    { sheet: "Par véhicule", rows: [
      ["Immatriculation", "Véhicule", "Client", "Type", "Mois", "CA HT", "Main-d’œuvre", "Pièces", "Marge directe", "Taux (%)", "Heures facturées", "Heures travaillées", "Données manquantes"],
      ...cases.map((r): SheetCell[] => { const c = caseResult(r); return [r.plate, r.vehicle, r.client, c.kind, r.month, c.revenue, r.labor_cost, r.parts_cost, c.margin, c.rate, c.kind === "Réalisé" ? r.billed_hours : r.pending_hours, round2(r.worked_seconds / 3600), c.missing.join(" ; ")]; }),
    ] },
    { sheet: "Par salarié", rows: [
      ["Salarié", "Heures travaillées", "Coût", "Heures facturées attribuées", "Main-d’œuvre facturée attribuée", "Marge", "Productivité (%)", "Coût horaire manquant"],
      ...people.map((p): SheetCell[] => [p.name, p.worked_hours, p.cost, p.billed_hours, p.revenue, p.margin, p.productivity, p.missing_cost ? "Oui" : "Non"]),
    ] },
    { sheet: "Par mois", rows: [
      ["Mois", "Facturé HT", "Devis acceptés HT", "Encaissé TTC", "Coûts directs", "Marge directe", "Charges fixes"],
      ...series.map((m): SheetCell[] => [m.label, m.invoiced, m.accepted, m.collected, m.cost, m.margin, m.fixed]),
    ] },
  ];
}
