import { isAdmin } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useState, type FormEvent } from "react";
import { ClientOnly, getRouteApi } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Lock, Plus, Search, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";
import { useProfit, useProfitReport } from "./profit-provider";
import { Modal } from "./workshop-dialogs";
import { Plate } from "./workshop-shared";
import { eur } from "@/lib/parts";
import { isoDay } from "@/lib/rates";
import { totals, type Invoice } from "@/lib/quotes";
import {
  caseResult, fixedCostsFor, hoursLabel, laborRateAt, monthEnd, monthLabel, monthOf, monthStart, monthlySeries, paidTotal,
  paymentMethods, peopleSummary, percentLabel, reportSheets, reportSummary, type FixedCost, type Payment,
} from "@/lib/profitability";
import { downloadProfitExcel, downloadProfitPdf } from "@/lib/profitability-export";

const route = getRouteApi("/rentabilite");
const PAGE_SIZE = 15;
const tabs = [
  ["synthese", "Tableau de bord"], ["vehicules", "Par véhicule"], ["salaries", "Par salarié"],
  ["encaissements", "Encaissements"], ["couts", "Coûts salariés"], ["charges", "Charges fixes"],
] as const;
type Tab = (typeof tabs)[number][0];
const validMonth = (value: string | undefined) => (value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null);
const dayLabel = (value: string) => new Date(value).toLocaleDateString("fr-FR");

export function RestrictedFinance() {
  return (
    <div className="empty-state">
      <Lock size={38} />
      <h1>Réservé à la direction</h1>
      <p>La rentabilité, les coûts salariaux et les objectifs ne sont consultables que par le responsable de l’atelier.</p>
    </div>
  );
}

function Pager({ page, total, change }: { page: number; total: number; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="table-footer">
      <span>{total ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, total)} sur {total}</span>
      {pages > 1 && (
        <div>
          <button className="pagination-button" aria-label="Page précédente" disabled={page <= 1} onClick={() => change(page - 1)}><ChevronLeft size={14} /></button>
          <span className="current-page">{page}</span>
          <button className="pagination-button" aria-label="Page suivante" disabled={page >= pages} onClick={() => change(page + 1)}><ChevronRight size={14} /></button>
        </div>
      )}
    </div>
  );
}

function useInvoicePayments(page: number, enabled: boolean) {
  const w = useWorkshop();
  const p = useProfit();
  const q = useQuery({
    queryKey: ["profit", "invoices", w.user?.id, page],
    enabled: enabled && !DEMO_BUILD && !!w.user && isAdmin(w.role),
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const from = (page - 1) * PAGE_SIZE;
      const r = await supabase.from("invoices").select("*", { count: "exact" }).order("issued_at", { ascending: false }).order("id").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
      if (r.error) throw r.error;
      const invoices = (r.data ?? []) as unknown as Invoice[];
      let payments: Payment[] = [];
      if (invoices.length) {
        const pay = await supabase.from("invoice_payments").select("*").in("invoice_id", invoices.map((i) => i.id)).order("paid_on", { ascending: false }).abortSignal(signal);
        if (pay.error) throw pay.error;
        payments = (pay.data ?? []) as Payment[];
      }
      return { invoices, payments, total: r.count ?? 0 };
    },
  });
  if (DEMO_BUILD) {
    const all = [...p.demoInvoices].sort((a, b) => b.issued_at.localeCompare(a.issued_at));
    return { invoices: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), payments: p.demoPayments, total: all.length, loading: false, error: false };
  }
  return { invoices: q.data?.invoices ?? [], payments: q.data?.payments ?? [], total: q.data?.total ?? 0, loading: q.isLoading, error: q.isError };
}

export function ProfitabilityPage() {
  const w = useWorkshop();
  const p = useProfit();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const today = isoDay();
  const from = validMonth(search.from) ?? `${today.slice(0, 4)}-01`;
  const to = (() => { const value = validMonth(search.to) ?? monthOf(today); return value < from ? from : value; })();
  const tab: Tab = tabs.some(([key]) => key === search.tab) ? (search.tab as Tab) : "synthese";
  const page = Math.max(1, Math.floor(search.page ?? 1));
  const term = (search.q ?? "").trim().toLowerCase();
  const filter = search.filter ?? "";
  const { report, loading, error, retry } = useProfitReport(monthStart(from), monthEnd(to));
  const invoices = useInvoicePayments(page, tab === "encaissements");
  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [costOpen, setCostOpen] = useState(false);
  const [fixedOpen, setFixedOpen] = useState(false);
  const [closing, setClosing] = useState<FixedCost | null>(null);
  const go = (next: { tab?: string; from?: string; to?: string; filter?: string; q?: string; page?: number }) =>
    void navigate({ to: ".", search: (prev) => ({ ...prev, ...next }) });

  if (!p.allowed) return <WorkshopShell><RestrictedFinance /></WorkshopShell>;

  const summary = reportSummary(report, p.fixedCosts, w.data.planning);
  const series = monthlySeries(report, p.fixedCosts);
  const people = peopleSummary(report, w.data.people);
  const period = from === to ? monthLabel(from) : `${monthLabel(from)} – ${monthLabel(to)}`;
  const rows = report.cases.filter((r) => {
    const c = caseResult(r);
    if (filter === "realise" && c.kind !== "Réalisé") return false;
    if (filter === "previsionnel" && c.kind !== "Prévisionnel") return false;
    if (filter === "incomplet" && !c.missing.length) return false;
    return !term || `${r.plate} ${r.vehicle} ${r.client}`.toLowerCase().includes(term);
  });
  const withoutCost = w.data.people.filter((person) => report.people.some((x) => x.person_id === person.id && x.uncosted_seconds > 0));
  const sheets = () => reportSheets(period, summary, report.cases, people, series);
  const fileBase = `rentabilite-${from}_${to}${DEMO_BUILD ? "-demonstration" : ""}`;
  async function exportFile(kind: "pdf" | "excel") {
    try {
      if (kind === "pdf")
        await downloadProfitPdf(`${fileBase}.pdf`, "Rentabilité · Carrosserie de Vendeville", period, sheets(),
          `${DEMO_BUILD ? "DONNÉES FICTIVES DE DÉMONSTRATION. " : ""}Marge directe = chiffre d’affaires facturé HT − coût de main-d’œuvre réel − coût d’achat des pièces consommées. Le prévisionnel (devis acceptés non facturés) n’est pas inclus dans le réalisé.`);
      else await downloadProfitExcel(`${fileBase}.xlsx`, sheets());
    } catch {
      toast.error("L’export n’a pas pu être créé");
    }
  }

  const kpis: { label: string; value: string; note: string; tone?: string }[] = [
    { label: "Facturé HT", value: eur(summary.invoiced), note: `${summary.invoiced_cases} dossier${summary.invoiced_cases > 1 ? "s" : ""} facturé${summary.invoiced_cases > 1 ? "s" : ""}` },
    { label: "Devis acceptés HT", value: eur(summary.accepted), note: "Selon la date d’accord" },
    { label: "Encaissé TTC", value: eur(summary.collected), note: `Reste à encaisser : ${eur(summary.receivable)}` },
    { label: "Marge directe", value: eur(summary.margin), note: `Taux : ${percentLabel(summary.margin_rate)}`, tone: summary.margin < 0 ? "warning" : "success" },
    { label: "Charges fixes", value: eur(summary.fixed_costs), note: "Sur les mois de la période" },
    { label: "Résultat après charges fixes", value: eur(summary.net), note: "Marge directe − charges fixes", tone: summary.net < 0 ? "warning" : "success" },
    { label: "Prévisionnel à facturer HT", value: eur(summary.pending), note: `Marge prévisionnelle : ${eur(summary.pending_margin)}` },
    { label: "Heures facturées / travaillées", value: `${hoursLabel(summary.billed_hours)} / ${hoursLabel(summary.worked_hours)}`, note: `Occupation : ${percentLabel(summary.occupancy)}` },
  ];

  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">DIRECTION · CONFIDENTIEL</div>
          <h1>Rentabilité</h1>
          <p>Marge directe = chiffre d’affaires facturé HT − coûts directs (main-d’œuvre réelle et pièces consommées). Le prévisionnel reste distinct du réalisé.</p>
        </div>
        <div className="profit-actions">
          <button className="button secondary" onClick={() => void exportFile("pdf")}><Download size={15} /> Exporter en PDF</button>
          <button className="button secondary" onClick={() => void exportFile("excel")}><FileSpreadsheet size={15} /> Exporter en Excel</button>
        </div>
      </div>
      {DEMO_BUILD && <div className="demo-notice"><TrendingUp size={16} /><span>Chiffres, coûts et règlements entièrement fictifs. Connectez-vous avec le compte responsable pour vos données réelles.</span></div>}
      <div className="profit-period">
        <label className="form-field"><span>Du mois</span><input type="month" value={from} max={to} onChange={(e) => e.target.value && go({ from: e.target.value, page: 1 })} /></label>
        <label className="form-field"><span>Au mois</span><input type="month" value={to} min={from} onChange={(e) => e.target.value && go({ to: e.target.value, page: 1 })} /></label>
        <span className="badge neutral">{period}</span>
      </div>
      <div className="quote-tabs parts-tabs" role="tablist" aria-label="Rubriques de rentabilité">
        {tabs.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} onClick={() => go({ tab: key, page: 1, q: "", filter: "" })}>{label}</button>)}
      </div>
      {error || p.error ? (
        <div className="alert-box"><AlertTriangle size={20} /><div><b>Les chiffres n’ont pas pu être chargés</b><p>Aucun montant n’est affiché plutôt qu’un montant incertain.</p></div><button className="text-button" onClick={() => { retry(); p.retry(); }}>Réessayer</button></div>
      ) : loading || p.loading ? (
        <div className="empty-small">Calcul de la rentabilité…</div>
      ) : (
        <>
          {tab === "synthese" && (
            <>
              {(summary.incomplete > 0 || withoutCost.length > 0) && (
                <div className="alert-box">
                  <AlertTriangle size={20} />
                  <div>
                    <b>Données manquantes : la marge affichée est surestimée</b>
                    <p>
                      {summary.incomplete > 0 && `${summary.incomplete} dossier${summary.incomplete > 1 ? "s" : ""} facturé${summary.incomplete > 1 ? "s" : ""} sans coût complet (temps, coût horaire ou pièces). `}
                      {withoutCost.length > 0 && `Coût horaire à renseigner pour : ${withoutCost.map((x) => x.display_name).join(", ")}.`}
                    </p>
                  </div>
                  <button className="text-button" onClick={() => go({ tab: "vehicules", filter: "incomplet", page: 1 })}>Voir les dossiers</button>
                </div>
              )}
              <div className="profit-kpis">
                {kpis.map((k) => (
                  <div className="stat-card" key={k.label}>
                    <span className="profit-kpi-label">{k.label}</span>
                    <b className={`profit-kpi-value ${k.tone ?? ""}`}>{k.value}</b>
                    <span className="profit-kpi-note">{k.note}</span>
                  </div>
                ))}
              </div>
              {summary.invoiced === 0 && summary.accepted === 0 && summary.collected === 0 ? (
                <div className="section-card"><h2>Aucune facture, aucun devis accepté ni règlement sur cette période</h2><p>Les indicateurs se remplissent à partir des factures émises, des temps chronométrés, des pièces consommées et des règlements enregistrés. Aucun chiffre n’est estimé.</p></div>
              ) : (
                <div className="profit-charts">
                  <section className="section-card">
                    <h2>Facturé, devis acceptés et encaissé</h2>
                    <p>Facturé et devis en HT ; encaissements en TTC.</p>
                    <div className="profit-chart">
                      <ClientOnly fallback={null}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                            <CartesianGrid vertical={false} stroke="var(--border)" />
                            <XAxis dataKey="short" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                            <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={54} />
                            <Tooltip formatter={(value) => eur(Number(value))} cursor={{ fill: "var(--secondary)" }} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            <Bar dataKey="invoiced" name="Facturé HT" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                            <Bar dataKey="accepted" name="Devis acceptés HT" fill="var(--profit-taupe)" radius={[3, 3, 0, 0]} />
                            <Bar dataKey="collected" name="Encaissé TTC" fill="var(--success)" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </ClientOnly>
                    </div>
                  </section>
                  <section className="section-card">
                    <h2>Marge directe et charges fixes</h2>
                    <p>Par mois de facturation des dossiers.</p>
                    <div className="profit-chart">
                      <ClientOnly fallback={null}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                            <CartesianGrid vertical={false} stroke="var(--border)" />
                            <XAxis dataKey="short" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                            <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={54} />
                            <Tooltip formatter={(value) => eur(Number(value))} cursor={{ fill: "var(--secondary)" }} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            <Bar dataKey="cost" name="Coûts directs" fill="var(--profit-taupe)" radius={[3, 3, 0, 0]} />
                            <Bar dataKey="margin" name="Marge directe" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                            <Bar dataKey="fixed" name="Charges fixes" fill="var(--warning)" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </ClientOnly>
                    </div>
                  </section>
                </div>
              )}
              <section className="vehicles-panel profit-panel">
                <div className="table-scroll">
                  <table className="parts-table">
                    <thead><tr><th>MOIS</th><th>FACTURÉ HT</th><th>DEVIS ACCEPTÉS HT</th><th>ENCAISSÉ TTC</th><th>COÛTS DIRECTS</th><th>MARGE DIRECTE</th><th>CHARGES FIXES</th><th>RÉSULTAT</th></tr></thead>
                    <tbody>
                      {series.map((m) => (
                        <tr key={m.month}><td><b>{m.label}</b></td><td>{eur(m.invoiced)}</td><td>{eur(m.accepted)}</td><td>{eur(m.collected)}</td><td>{eur(m.cost)}</td><td>{eur(m.margin)}</td><td>{eur(m.fixed)}</td><td className={m.margin - m.fixed < 0 ? "profit-negative" : ""}>{eur(m.margin - m.fixed)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {tab === "vehicules" && (
            <section className="vehicles-panel profit-panel">
              <div className="table-toolbar">
                <label className="search-box"><Search size={15} /><ClientOnly fallback={<span className="search-placeholder">Immatriculation, véhicule, client…</span>}><input aria-label="Rechercher un dossier" value={search.q ?? ""} onChange={(e) => go({ q: e.target.value, page: 1 })} placeholder="Immatriculation, véhicule, client…" /></ClientOnly></label>
                <div className="filter-controls">
                  <select aria-label="Filtrer les dossiers" value={filter} onChange={(e) => go({ filter: e.target.value, page: 1 })}>
                    <option value="">Tous les dossiers</option><option value="realise">Réalisé (facturé)</option><option value="previsionnel">Prévisionnel (devis accepté)</option><option value="incomplet">Données manquantes</option>
                  </select>
                </div>
              </div>
              {rows.length === 0 ? <div className="empty-small">Aucun dossier facturé ni devis accepté en attente pour ces critères.</div> : (
                <div className="table-scroll">
                  <table className="parts-table">
                    <thead><tr><th>VÉHICULE</th><th>TYPE</th><th>CA HT</th><th>MAIN-D’ŒUVRE</th><th>PIÈCES</th><th>MARGE DIRECTE</th><th>HEURES</th><th>À VÉRIFIER</th></tr></thead>
                    <tbody>
                      {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((r) => {
                        const c = caseResult(r);
                        const billed = c.kind === "Réalisé" ? r.billed_hours : r.pending_hours;
                        return (
                          <tr key={r.case_id}>
                            <td><Plate value={r.plate} /><b style={{ marginTop: 7 }}>{r.vehicle}</b><small className="profit-sub">{r.client}</small></td>
                            <td><span className={`badge ${c.kind === "Réalisé" ? "success" : "active"}`}>{c.kind}</span>{c.kind === "Réalisé" && r.month && <small className="profit-sub">{monthLabel(r.month)}</small>}{c.kind === "Réalisé" && r.pending_ht > 0 && <small className="profit-sub">+ {eur(r.pending_ht)} à facturer</small>}</td>
                            <td>{eur(c.revenue)}</td>
                            <td>{eur(r.labor_cost)}</td>
                            <td>{eur(r.parts_cost)}</td>
                            <td><b className={c.margin < 0 ? "profit-negative" : ""}>{eur(c.margin)}</b><small className="profit-sub">{percentLabel(c.rate)}</small></td>
                            <td>{hoursLabel(billed)} {c.kind === "Réalisé" ? "facturées" : "prévues"}<small className="profit-sub">{hoursLabel(r.worked_seconds / 3600)} travaillées</small></td>
                            <td>{c.missing.length ? c.missing.map((label) => <span className="badge warning profit-missing" key={label}>{label}</span>) : <span className="badge neutral">Complet</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager page={page} total={rows.length} change={(next) => go({ page: next })} />
            </section>
          )}

          {tab === "salaries" && (
            <section className="vehicles-panel profit-panel">
              <p className="profit-panel-note">Sur les dossiers facturés de la période. La main-d’œuvre facturée est répartie entre les salariés au prorata du temps chronométré sur chaque dossier.</p>
              {people.length === 0 ? <div className="empty-small">Aucun temps de travail sur un dossier facturé pendant cette période.</div> : (
                <div className="table-scroll">
                  <table className="parts-table">
                    <thead><tr><th>SALARIÉ</th><th>HEURES TRAVAILLÉES</th><th>COÛT EMPLOYEUR</th><th>HEURES FACTURÉES</th><th>MAIN-D’ŒUVRE FACTURÉE</th><th>MARGE</th><th>PRODUCTIVITÉ</th></tr></thead>
                    <tbody>
                      {people.map((x) => (
                        <tr key={x.person_id}>
                          <td><b>{x.name}</b>{x.missing_cost && <span className="badge warning profit-missing">Coût horaire manquant</span>}</td>
                          <td>{hoursLabel(x.worked_hours)}</td><td>{eur(x.cost)}</td><td>{hoursLabel(x.billed_hours)}</td><td>{eur(x.revenue)}</td>
                          <td><b className={x.margin < 0 ? "profit-negative" : ""}>{eur(x.margin)}</b></td><td>{percentLabel(x.productivity)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === "encaissements" && (
            <section className="vehicles-panel profit-panel">
              <p className="profit-panel-note">Toutes les factures, de la plus récente à la plus ancienne. Les règlements n’altèrent jamais la facture émise.</p>
              {invoices.error ? <div className="empty-small">Les factures n’ont pas pu être chargées.</div> : invoices.loading ? <div className="empty-small">Chargement des factures…</div> : invoices.invoices.length === 0 ? <div className="empty-small">Aucune facture émise.</div> : (
                <div className="table-scroll">
                  <table className="parts-table">
                    <thead><tr><th>FACTURE</th><th>CLIENT</th><th>TOTAL TTC</th><th>RÉGLÉ</th><th>RESTE DÛ</th><th>RÈGLEMENTS</th><th /></tr></thead>
                    <tbody>
                      {invoices.invoices.map((inv) => {
                        const ttc = totals(inv.lines, inv.vat_rate).ttc;
                        const paid = paidTotal(invoices.payments, inv.id);
                        const own = invoices.payments.filter((x) => x.invoice_id === inv.id);
                        return (
                          <tr key={inv.id}>
                            <td><b>{inv.number}</b><small className="profit-sub">{dayLabel(inv.issued_at)}</small></td>
                            <td>{inv.customer_name}<small className="profit-sub">{inv.vehicle}</small></td>
                            <td>{eur(ttc)}</td><td>{eur(paid)}</td>
                            <td><span className={`badge ${ttc - paid <= 0.004 ? "success" : paid > 0 ? "active" : "warning"}`}>{ttc - paid <= 0.004 ? "Soldée" : eur(ttc - paid)}</span></td>
                            <td>{own.length ? own.map((x) => <small className="profit-sub" key={x.id}>{dayLabel(x.paid_on)} · {x.method} · {eur(x.amount)}{x.note ? ` · ${x.note}` : ""}</small>) : "—"}</td>
                            <td><button className="button secondary small" aria-label={`Enregistrer un règlement pour ${inv.number}`} onClick={() => setPayInvoice(inv)}>Enregistrer un règlement</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager page={page} total={invoices.total} change={(next) => go({ page: next })} />
            </section>
          )}

          {tab === "couts" && (
            <section className="section-card">
              <div className="section-row"><h2>Coût horaire employeur par salarié</h2><button className="button primary small" onClick={() => setCostOpen(true)}><Plus size={14} /> Nouveau coût horaire</button></div>
              <p>Coût chargé d’une heure de travail, distinct du tarif facturé au client. Chaque changement s’ajoute à l’historique avec sa date d’effet : les dossiers passés gardent le coût en vigueur à leur date.</p>
              <table className="rates-table">
                <thead><tr><th>SALARIÉ</th><th>COÛT EN VIGUEUR</th><th>HISTORIQUE</th></tr></thead>
                <tbody>
                  {w.data.people.map((person) => {
                    const current = laborRateAt(p.laborCosts, person.id, today);
                    const history = p.laborCosts.filter((c) => c.person_id === person.id).sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at));
                    return (
                      <tr key={person.id}>
                        <td>{person.display_name}</td>
                        <td>{current === null ? <span className="badge warning">À renseigner</span> : `${eur(current)} / h`}</td>
                        <td>{history.length ? history.map((c) => <small className="profit-sub" key={c.id}>{eur(c.hourly_cost)} / h à partir du {dayLabel(c.effective_from)} · saisi le {dayLabel(c.created_at)} par {w.data.people.find((x) => x.id === c.created_by)?.display_name ?? (c.created_by === "demo" ? "la démonstration" : "le responsable")}</small>) : "Aucun coût enregistré"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          {tab === "charges" && (
            <section className="section-card">
              <div className="section-row"><h2>Charges fixes mensuelles</h2><button className="button primary small" onClick={() => setFixedOpen(true)}><Plus size={14} /> Nouvelle charge fixe</button></div>
              <p>Loyer, assurances, abonnements, salaires administratifs… Elles sont déduites de la marge directe, mois par mois. Total pour {monthLabel(to)} : <b>{eur(fixedCostsFor(p.fixedCosts, to))}</b>.</p>
              {p.fixedCosts.length === 0 ? <div className="empty-small">Aucune charge fixe enregistrée : le résultat après charges fixes est égal à la marge directe.</div> : (
                <table className="rates-table">
                  <thead><tr><th>CHARGE</th><th>MONTANT MENSUEL</th><th>PÉRIODE</th><th /></tr></thead>
                  <tbody>
                    {[...p.fixedCosts].sort((a, b) => a.label.localeCompare(b.label, "fr")).map((c) => (
                      <tr key={c.id}>
                        <td>{c.label}</td><td>{eur(c.monthly_amount)}</td>
                        <td>Depuis {monthLabel(monthOf(c.start_month))}{c.end_month ? ` jusqu’à ${monthLabel(monthOf(c.end_month))}` : " · en cours"}</td>
                        <td><button className="text-button" aria-label={`Modifier la fin de ${c.label}`} onClick={() => setClosing(c)}>{c.end_month ? "Modifier la fin" : "Clôturer"}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}

      {payInvoice && <PaymentForm invoice={payInvoice} paid={paidTotal(invoices.payments, payInvoice.id)} close={() => setPayInvoice(null)} />}
      {costOpen && <LaborCostForm close={() => setCostOpen(false)} />}
      {fixedOpen && <FixedCostForm close={() => setFixedOpen(false)} />}
      {closing && <FixedCostEndForm cost={closing} close={() => setClosing(null)} />}
    </WorkshopShell>
  );
}

function PaymentForm({ invoice, paid, close }: { invoice: Invoice; paid: number; close: () => void }) {
  const p = useProfit();
  const ttc = totals(invoice.lines, invoice.vat_rate).ttc;
  const rest = Math.round((ttc - paid) * 100) / 100;
  const [form, setForm] = useState({ amount: rest > 0 ? String(rest) : "", paid_on: isoDay(), method: "Carte", note: "" });
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await p.act("payment", null, { invoice_id: invoice.id, amount: Number(form.amount.replace(",", ".")), paid_on: form.paid_on, method: form.method, note: form.note });
      close();
    } catch { /* erreur affichée */ }
  }
  return (
    <Modal title={`Règlement · ${invoice.number}`} description={`Total TTC ${eur(ttc)} · déjà réglé ${eur(paid)} · reste dû ${eur(rest)}. Un montant négatif corrige une saisie erronée.`} close={close}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="form-field"><span>Montant TTC</span><input inputMode="decimal" required value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} /></label>
          <label className="form-field"><span>Date du règlement</span><input type="date" required value={form.paid_on} onChange={(e) => setForm((f) => ({ ...f, paid_on: e.target.value }))} /></label>
        </div>
        <label className="form-field"><span>Mode de règlement</span><select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}>{paymentMethods.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label className="form-field"><span>Note (facultatif)</span><input maxLength={300} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} /></label>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={p.busy}>Enregistrer le règlement</button></div>
      </form>
    </Modal>
  );
}

function LaborCostForm({ close }: { close: () => void }) {
  const w = useWorkshop();
  const p = useProfit();
  const [form, setForm] = useState({ person_id: w.data.people[0]?.id ?? "", hourly_cost: "", effective_from: isoDay() });
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await p.act("labor_cost", null, { person_id: form.person_id, hourly_cost: Number(form.hourly_cost.replace(",", ".")), effective_from: form.effective_from });
      close();
    } catch { /* erreur affichée */ }
  }
  return (
    <Modal title="Nouveau coût horaire" description="Coût employeur chargé d’une heure de travail. L’ancien coût reste dans l’historique et s’applique aux dates antérieures." close={close}>
      <form onSubmit={submit}>
        <label className="form-field"><span>Salarié</span><select required value={form.person_id} onChange={(e) => setForm((f) => ({ ...f, person_id: e.target.value }))}>{w.data.people.map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
        <div className="form-grid">
          <label className="form-field"><span>Coût horaire employeur (€)</span><input inputMode="decimal" required value={form.hourly_cost} onChange={(e) => setForm((f) => ({ ...f, hourly_cost: e.target.value }))} /></label>
          <label className="form-field"><span>Date d’effet</span><input type="date" required value={form.effective_from} onChange={(e) => setForm((f) => ({ ...f, effective_from: e.target.value }))} /></label>
        </div>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={p.busy}>Enregistrer le coût horaire</button></div>
      </form>
    </Modal>
  );
}

function FixedCostForm({ close }: { close: () => void }) {
  const p = useProfit();
  const [form, setForm] = useState({ label: "", monthly_amount: "", start_month: monthOf(isoDay()), end_month: "" });
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await p.act("fixed_cost", null, { label: form.label, monthly_amount: Number(form.monthly_amount.replace(",", ".")), start_month: monthStart(form.start_month), end_month: form.end_month ? monthStart(form.end_month) : "" });
      close();
    } catch { /* erreur affichée */ }
  }
  return (
    <Modal title="Nouvelle charge fixe" description="Montant mensuel hors taxes, déduit de la marge directe pour chaque mois couvert." close={close}>
      <form onSubmit={submit}>
        <label className="form-field"><span>Libellé de la charge</span><input required maxLength={120} value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} /></label>
        <label className="form-field"><span>Montant mensuel (€)</span><input inputMode="decimal" required value={form.monthly_amount} onChange={(e) => setForm((f) => ({ ...f, monthly_amount: e.target.value }))} /></label>
        <div className="form-grid">
          <label className="form-field"><span>Premier mois</span><input type="month" required value={form.start_month} onChange={(e) => setForm((f) => ({ ...f, start_month: e.target.value }))} /></label>
          <label className="form-field"><span>Dernier mois (facultatif)</span><input type="month" value={form.end_month} min={form.start_month} onChange={(e) => setForm((f) => ({ ...f, end_month: e.target.value }))} /></label>
        </div>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={p.busy}>Enregistrer la charge fixe</button></div>
      </form>
    </Modal>
  );
}

function FixedCostEndForm({ cost, close }: { cost: FixedCost; close: () => void }) {
  const p = useProfit();
  const [end, setEnd] = useState(cost.end_month ? monthOf(cost.end_month) : monthOf(isoDay()));
  async function save(value: string) {
    try {
      await p.act("fixed_cost_end", cost.id, { end_month: value ? monthStart(value) : "" });
      close();
    } catch { /* erreur affichée */ }
  }
  return (
    <Modal title={`Fin de la charge · ${cost.label}`} description="La charge reste comptée jusqu’au dernier mois indiqué. Le montant passé n’est pas modifié : pour un nouveau montant, clôturez puis créez une nouvelle charge." close={close}>
      <form onSubmit={(e) => { e.preventDefault(); void save(end); }}>
        <label className="form-field"><span>Dernier mois compté</span><input type="month" required value={end} min={monthOf(cost.start_month)} onChange={(e) => setEnd(e.target.value)} /></label>
        <div className="modal-actions">
          {cost.end_month && <button type="button" className="button secondary" disabled={p.busy} onClick={() => void save("")}>Rouvrir sans date de fin</button>}
          <button type="button" className="button secondary" onClick={close}>Annuler</button>
          <button className="button primary" disabled={p.busy}>Enregistrer la fin</button>
        </div>
      </form>
    </Modal>
  );
}
