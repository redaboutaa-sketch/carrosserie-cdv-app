import { describe, expect, it } from "vitest";
import {
  buildReport, caseResult, fixedCostsFor, laborRateAt, makeProfitDemo, metricActual, monthsBetween, objectiveProgress, objectiveTarget,
  peopleSummary, profitDemoAction, reportSheets, reportSummary, monthlySeries, validatePayment,
  type FixedCost, type LaborCost, type Objective, type ReportInput,
} from "@/lib/profitability";
import { createProfitPdf } from "@/lib/profitability-export";
import { defaultPlanning, makeDemo, type Case, type Task } from "@/lib/workshop";
import { makeRateDemo } from "@/lib/rates";
import type { Invoice, Quote } from "@/lib/quotes";

const demo = makeDemo(new Date("2026-12-16T10:00:00"));
const base = demo.cases[0] as Case;
const kase = (id: string, extra: Partial<Case> = {}): Case => ({ ...base, id, plate: `AA-${id}`, entry_date: "2026-11-02", returned_at: null, ...extra });
const task = (id: string, case_id: string, assignee_id: string | null, worked_seconds: number, extra: Partial<Task> = {}): Task => ({
  ...(demo.tasks[0] as Task), id, case_id, assignee_id, worked_seconds, timer_started_at: null, status: "Terminée",
  planned_start: "2026-11-03T12:00:00", planned_minutes: 120, ...extra,
});
const doc = { customer_name: "Client fictif", customer_email: "", customer_address: "", vehicle: "Véhicule fictif", vat_rate: 20 };
const invoice = (id: string, case_id: string, issued_at: string, lines: Invoice["lines"]): Invoice => ({ ...doc, id, number: id, quote_id: `q-${id}`, case_id, issued_at, lines });
const quote = (id: string, case_id: string, status: Quote["status"], accepted_at: string | null, lines: Quote["lines"]): Quote => ({
  ...doc, id, number: id, case_id, status, accepted_at, accepted_method: null, accepted_by: null, accepted_proof_path: "", sent_at: null, sent_by: null,
  send_status: "", send_error: "", send_provider_id: "", send_attempted_at: null, send_attempt_id: null, send_origin: "", created_at: "2026-11-01T12:00:00", lines,
});
const cost = (person_id: string, hourly_cost: number, effective_from: string, created_at = "2026-01-01T00:00:00Z"): LaborCost => ({ id: `${person_id}-${effective_from}-${created_at}`, person_id, hourly_cost, effective_from, created_by: null, created_at });
const input = (extra: Partial<ReportInput>): ReportInput => ({
  cases: [kase("a"), kase("b")], tasks: [], invoices: [], quotes: [], movements: [], payments: [], laborCosts: [], rates: makeRateDemo(),
  absences: [], technicianIds: ["p1", "p2"], from: "2026-11-01", to: "2026-11-30", nowMs: Date.parse("2026-12-16T10:00:00"), ...extra,
});
const lines = [
  { kind: "T1", label: "Main-d’œuvre", qty: 4, unit_price: 100 },
  { kind: "Ingrédients", label: "Ingrédients peinture", qty: 2, unit_price: 75 },
  { kind: "Pièce", label: "Aile", qty: 1, unit_price: 300 },
];

describe("rentabilité", () => {
  it("calcule la marge directe : CA facturé HT − main-d’œuvre réelle − pièces consommées", () => {
    const report = buildReport(input({
      invoices: [invoice("f1", "a", "2026-11-20T12:00:00", lines)],
      tasks: [task("t1", "a", "p1", 3 * 3600), task("t2", "a", "p2", 3600)],
      laborCosts: [cost("p1", 30, "2026-01-01"), cost("p2", 40, "2026-01-01")],
      movements: [{ case_id: "a", kind: "consumption", quantity: -1, unit_price: 180 }, { case_id: "a", kind: "reservation", quantity: -1, unit_price: 0 }],
    }));
    const row = report.cases[0]!;
    expect(row).toMatchObject({ invoiced_ht: 850, labor_ht: 400, parts_ht: 300, billed_hours: 4, labor_cost: 130, parts_cost: 180, month: "2026-11" });
    expect(caseResult(row)).toMatchObject({ kind: "Réalisé", revenue: 850, cost: 310, margin: 540, missing: [] });
    const summary = reportSummary(report, [], defaultPlanning);
    expect(summary).toMatchObject({ invoiced: 850, margin: 540, margin_rate: 63.5, billed_hours: 4, worked_hours: 4, incomplete: 0 });
  });

  it("garde le prévisionnel (devis acceptés non facturés) distinct du réalisé", () => {
    const report = buildReport(input({
      invoices: [invoice("f1", "a", "2026-11-20T12:00:00", lines)],
      quotes: [quote("d1", "b", "Accepté", "2026-11-10T12:00:00", lines), quote("d2", "a", "Facturé", "2026-11-05T12:00:00", lines), quote("d3", "b", "Envoyé", null, lines)],
      tasks: [task("t1", "b", "p1", 3600)],
      laborCosts: [cost("p1", 30, "2026-01-01")],
    }));
    const forecast = report.cases.find((r) => r.case_id === "b")!;
    expect(caseResult(forecast)).toMatchObject({ kind: "Prévisionnel", revenue: 850, margin: 820 });
    const summary = reportSummary(report, [], defaultPlanning);
    expect(summary.invoiced).toBe(850);
    expect(summary.pending).toBe(850);
    expect(summary.pending_margin).toBe(820);
    expect(summary.accepted).toBe(1700);
  });

  it("ignore les factures hors période", () => {
    const report = buildReport(input({ invoices: [invoice("f1", "a", "2026-10-31T12:00:00", lines)] }));
    expect(report.cases).toHaveLength(0);
    expect(reportSummary(report, [], defaultPlanning).invoiced).toBe(0);
  });

  it("signale les données manquantes au lieu d’inventer un coût", () => {
    const report = buildReport(input({
      invoices: [invoice("f1", "a", "2026-11-20T12:00:00", lines)],
      tasks: [task("t1", "a", "p1", 3600), task("t2", "a", null, 0)],
    }));
    const result = caseResult(report.cases[0]!);
    expect(result.cost).toBe(0);
    expect(result.missing).toEqual(["Coût horaire du salarié manquant", "Temps non chronométré", "Coût d’achat des pièces non enregistré"]);
    expect(reportSummary(report, [], defaultPlanning).incomplete).toBe(1);
  });

  it("applique le coût horaire en vigueur à la date du travail, sans effet rétroactif", () => {
    const costs = [cost("p1", 30, "2026-01-01"), cost("p1", 36, "2026-11-10"), cost("p1", 35, "2026-11-10", "2026-01-02T00:00:00Z"), cost("p2", 99, "2026-01-01")];
    expect(laborRateAt(costs, "p1", "2026-11-09")).toBe(30);
    expect(laborRateAt(costs, "p1", "2026-11-10")).toBe(35);
    expect(laborRateAt(costs, "p1", "2025-12-31")).toBeNull();
    const report = buildReport(input({
      invoices: [invoice("f1", "a", "2026-11-20T12:00:00", lines)],
      tasks: [task("t1", "a", "p1", 3600, { planned_start: "2026-11-03T12:00:00" }), task("t2", "a", "p1", 3600, { planned_start: "2026-11-12T12:00:00" })],
      laborCosts: costs,
    }));
    expect(report.cases[0]!.labor_cost).toBe(65);
  });

  it("répartit la main-d’œuvre facturée entre salariés au prorata du temps passé", () => {
    const report = buildReport(input({
      invoices: [invoice("f1", "a", "2026-11-20T12:00:00", lines)],
      tasks: [task("t1", "a", "p1", 3 * 3600), task("t2", "a", "p2", 3600)],
      laborCosts: [cost("p1", 30, "2026-01-01")],
    }));
    const people = peopleSummary(report, [{ id: "p1", display_name: "Alice" }, { id: "p2", display_name: "Bruno" }]);
    expect(people[0]).toMatchObject({ name: "Alice", worked_hours: 3, cost: 90, billed_hours: 3, revenue: 300, margin: 210, productivity: 100, missing_cost: false });
    expect(people[1]).toMatchObject({ name: "Bruno", revenue: 100, cost: 0, missing_cost: true });
  });

  it("déduit les charges fixes des seuls mois couverts", () => {
    const fixed: FixedCost[] = [
      { id: "1", label: "Loyer", monthly_amount: 2000, start_month: "2026-01-01", end_month: null, created_by: null, created_at: "" },
      { id: "2", label: "Leasing", monthly_amount: 500, start_month: "2026-03-01", end_month: "2026-10-01", created_by: null, created_at: "" },
    ];
    expect(fixedCostsFor(fixed, "2026-02")).toBe(2000);
    expect(fixedCostsFor(fixed, "2026-10")).toBe(2500);
    expect(fixedCostsFor(fixed, "2026-11")).toBe(2000);
    const report = buildReport(input({ from: "2026-10-01", to: "2026-11-30", invoices: [invoice("f1", "a", "2026-11-20T12:00:00", lines)] }));
    const summary = reportSummary(report, fixed, defaultPlanning);
    expect(summary.fixed_costs).toBe(4500);
    expect(summary.net).toBe(850 - 4500);
    expect(monthlySeries(report, fixed).map((m) => [m.month, m.invoiced, m.fixed])).toEqual([["2026-10", 0, 2500], ["2026-11", 850, 2000]]);
  });

  it("distingue encaissé et reste à encaisser, et refuse un règlement supérieur au reste dû", () => {
    const inv = invoice("f1", "a", "2026-11-20T12:00:00", lines);
    const payment = { id: "p", invoice_id: "f1", amount: 500, paid_on: "2026-11-25", method: "Carte", note: "", created_by: null, created_at: "" };
    const report = buildReport(input({ invoices: [inv], payments: [payment, { ...payment, id: "x", paid_on: "2026-12-02", amount: 100 }] }));
    expect(reportSummary(report, [], defaultPlanning).collected).toBe(500);
    expect(report.receivable).toBe(1020 - 600);
    const p = { invoice_id: "f1", paid_on: "2026-12-03", method: "Virement", note: "" };
    expect(validatePayment({ ...p, amount: 420 }, 1020, 600).amount).toBe(420);
    expect(() => validatePayment({ ...p, amount: 420.01 }, 1020, 600)).toThrow("dépasserait");
    expect(() => validatePayment({ ...p, amount: -700 }, 1020, 600)).toThrow("correction");
    expect(() => validatePayment({ ...p, amount: 10, method: "Troc" }, 1020, 600)).toThrow("Mode");
  });

  it("calcule le taux d’occupation et les véhicules traités de la période", () => {
    const report = buildReport(input({
      cases: [kase("a", { returned_at: "2026-11-12T12:00:00" }), kase("b", { returned_at: "2026-12-02T12:00:00" })],
      tasks: [task("t1", "a", "p1", 0, { planned_minutes: 1200 }), task("t2", "a", "p2", 0, { planned_start: null })],
      absences: [{ id: "x", person_id: "p1", kind: "Congé", start_date: "2026-11-27", end_date: "2026-11-30", note: "" }],
    }));
    expect(report.monthly[0]).toMatchObject({ month: "2026-11", weekdays: 21, absence_days: 2, vehicles: 1, planned_minutes: 1200 });
    const summary = reportSummary(report, [], defaultPlanning);
    expect(summary.vehicles).toBe(1);
    expect(summary.occupancy).toBe(5);
    expect(metricActual(summary, "occupancy")).toBe(5);
  });

  it("suit la progression d’un objectif avec la dernière cible enregistrée", () => {
    const o = (target: number, created_at: string, period_start = "2026-11-01"): Objective => ({ id: created_at, metric: "revenue", period: "month", period_start, target, created_by: null, created_at });
    const objectives = [o(1000, "2026-11-01T08:00:00Z"), o(2000, "2026-11-05T08:00:00Z"), o(9000, "2026-12-01T08:00:00Z", "2026-12-01")];
    expect(objectiveTarget(objectives, "revenue", "month", "2026-11-01")).toBe(2000);
    expect(objectiveTarget(objectives, "margin", "month", "2026-11-01")).toBeNull();
    expect(objectiveProgress(850, 2000)).toEqual({ rate: 42.5, reached: false, remaining: 1150 });
    expect(objectiveProgress(2100, 2000)).toMatchObject({ rate: 105, reached: true, remaining: 0 });
    expect(objectiveProgress(850, null).rate).toBeNull();
    expect(monthsBetween("2026-11-01", "2027-02-10")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });

  it("tient une démonstration fictive cohérente et exportable", async () => {
    const now = new Date("2026-12-16T10:00:00");
    let state = makeProfitDemo(demo.cases, demo.tasks, now);
    expect(state.invoices.length).toBeGreaterThan(0);
    state = profitDemoAction(state, "labor_cost", null, { person_id: "person-1", hourly_cost: 34, effective_from: "2026-12-01" }, "2026-12-16T10:00:00Z", state.invoices);
    expect(laborRateAt(state.laborCosts, "person-1", "2026-12-16")).toBe(34);
    expect(laborRateAt(state.laborCosts, "person-1", "2026-11-30")).toBe(32);
    const paid = state.invoices[0]!;
    expect(() => profitDemoAction(state, "payment", null, { invoice_id: paid.id, amount: 1, paid_on: "2026-12-16", method: "Carte", note: "" }, "n", state.invoices)).toThrow("dépasserait");
    const report = buildReport({
      cases: demo.cases, tasks: demo.tasks, invoices: state.invoices, quotes: state.quotes, movements: [], payments: state.payments,
      laborCosts: state.laborCosts, rates: makeRateDemo(), absences: demo.absences, technicianIds: ["person-1", "person-2"],
      from: "2026-12-01", to: "2026-12-31", nowMs: now.getTime(),
    });
    const summary = reportSummary(report, state.fixedCosts, demo.planning);
    expect(summary.invoiced).toBeGreaterThan(0);
    expect(summary.pending).toBeGreaterThan(0);
    const sheets = reportSheets("décembre 2026", summary, report.cases, peopleSummary(report, demo.people), monthlySeries(report, state.fixedCosts));
    expect(sheets.map((s) => s.sheet)).toEqual(["Synthèse", "Par véhicule", "Par salarié", "Par mois"]);
    expect(sheets[0]!.rows[1]).toEqual(["Chiffre d’affaires facturé HT", summary.invoiced]);
    expect(sheets[1]!.rows).toHaveLength(report.cases.length + 1);
    const pdf = await createProfitPdf("Rentabilité", "décembre 2026", sheets, "Données fictives");
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });
});
