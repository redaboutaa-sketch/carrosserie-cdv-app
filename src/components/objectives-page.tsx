import { DEMO_BUILD } from "@/lib/demo";
import { useState, type FormEvent } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, Target } from "lucide-react";
import { toast } from "sonner";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";
import { useProfit, useProfitReport } from "./profit-provider";
import { RestrictedFinance } from "./profitability-page";
import { Modal } from "./workshop-dialogs";
import { isoDay } from "@/lib/rates";
import {
  metricActual, metricValueLabel, monthLabel, monthOf, monthsBetween, objectiveMetrics, objectiveProgress, objectiveTarget,
  percentLabel, reportSummary, type ObjectivePeriod, type Summary,
} from "@/lib/profitability";

const route = getRouteApi("/objectifs");

export function ObjectivesPage() {
  const w = useWorkshop();
  const p = useProfit();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const month = search.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month) ? search.month : monthOf(isoDay());
  const year = month.slice(0, 4);
  const { report, loading, error, retry } = useProfitReport(`${year}-01-01`, `${year}-12-31`);
  const [editing, setEditing] = useState<ObjectivePeriod | null>(null);
  if (!p.allowed) return <WorkshopShell><RestrictedFinance /></WorkshopShell>;

  const monthSummary = reportSummary(report, p.fixedCosts, w.data.planning, [month]);
  const yearSummary = reportSummary(report, p.fixedCosts, w.data.planning, monthsBetween(`${year}-01-01`, `${month}-01`));
  const blocks: { period: ObjectivePeriod; title: string; note: string; start: string; summary: Summary }[] = [
    { period: "month", title: `Mois de ${monthLabel(month)}`, note: "Réalisé du mois sélectionné.", start: `${month}-01`, summary: monthSummary },
    { period: "year", title: `Année ${year}`, note: `Cumul de janvier à ${monthLabel(month)}.`, start: `${year}-01-01`, summary: yearSummary },
  ];
  const current = blocks.find((b) => b.period === editing);

  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">DIRECTION · CONFIDENTIEL</div>
          <h1>Objectifs</h1>
          <p>Cibles mensuelles et annuelles comparées au réalisé : chiffre d’affaires, marge, heures facturées, occupation et véhicules traités.</p>
        </div>
        <label className="form-field objective-month"><span>Mois suivi</span><input type="month" value={month} onChange={(e) => e.target.value && void navigate({ to: ".", search: { month: e.target.value } })} /></label>
      </div>
      {DEMO_BUILD && <div className="demo-notice"><Target size={16} /><span>Objectifs et résultats entièrement fictifs. Connectez-vous avec le compte responsable pour fixer vos objectifs réels.</span></div>}
      {error || p.error ? (
        <div className="alert-box"><AlertTriangle size={20} /><div><b>La progression n’a pas pu être calculée</b><p>Aucun chiffre n’est affiché plutôt qu’un chiffre incertain.</p></div><button className="text-button" onClick={() => { retry(); p.retry(); }}>Réessayer</button></div>
      ) : loading || p.loading ? (
        <div className="empty-small">Calcul de la progression…</div>
      ) : (
        blocks.map((b) => (
          <section className="section-card" key={b.period} aria-label={b.title}>
            <div className="section-row"><h2><Target size={17} /> {b.title}</h2><button className="button secondary small" onClick={() => setEditing(b.period)}>{b.period === "month" ? "Définir les objectifs du mois" : "Définir les objectifs de l’année"}</button></div>
            <p>{b.note}</p>
            <div className="objective-grid">
              {objectiveMetrics.map((m) => {
                const target = objectiveTarget(p.objectives, m.key, b.period, b.start);
                const actual = metricActual(b.summary, m.key);
                const progress = objectiveProgress(actual, target);
                return (
                  <div className="objective-card" key={m.key}>
                    <span className="objective-label">{m.label}</span>
                    <b className="objective-value">{metricValueLabel(m.key, actual)}</b>
                    {target === null ? (
                      <span className="objective-note">Aucun objectif fixé</span>
                    ) : (
                      <>
                        <div className={`progress-track objective-track ${progress.reached ? "success" : ""}`} role="progressbar" aria-label={`Progression · ${m.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(progress.rate ?? 0))}>
                          <span style={{ width: `${Math.min(100, progress.rate ?? 0)}%` }} />
                        </div>
                        <span className="objective-note">
                          {progress.reached ? <><CheckCircle2 size={12} /> Objectif atteint · </> : null}
                          {percentLabel(progress.rate)} de {metricValueLabel(m.key, target)}
                          {!progress.reached && progress.remaining !== null ? ` · reste ${metricValueLabel(m.key, progress.remaining)}` : ""}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
      {current && <ObjectiveForm period={current.period} start={current.start} title={current.title} close={() => setEditing(null)} />}
    </WorkshopShell>
  );
}

function ObjectiveForm({ period, start, title, close }: { period: ObjectivePeriod; start: string; title: string; close: () => void }) {
  const p = useProfit();
  const initial = Object.fromEntries(objectiveMetrics.map((m) => [m.key, String(objectiveTarget(p.objectives, m.key, period, start) ?? "")]));
  const [form, setForm] = useState<Record<string, string>>(initial);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const changed = objectiveMetrics.filter((m) => (form[m.key] ?? "").trim() !== "" && form[m.key] !== initial[m.key]);
    try {
      for (const m of changed)
        await p.act("objective", null, { metric: m.key, period, period_start: start, target: Number((form[m.key] ?? "").replace(",", ".")) }, true);
      if (changed.length) toast.success(`${changed.length} objectif${changed.length > 1 ? "s" : ""} enregistré${changed.length > 1 ? "s" : ""}`);
      close();
    } catch { /* erreur affichée */ }
  }
  return (
    <Modal title={`Objectifs · ${title}`} description="Laissez un champ vide pour ne pas fixer d’objectif. Chaque modification est conservée dans l’historique avec son auteur." close={close}>
      <form onSubmit={submit}>
        {objectiveMetrics.map((m) => (
          <label className="form-field" key={m.key}><span>{m.label}{m.unit ? ` (${m.unit})` : ""}</span><input inputMode="decimal" value={form[m.key] ?? ""} onChange={(e) => setForm((f) => ({ ...f, [m.key]: e.target.value }))} /></label>
        ))}
        <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={p.busy}>Enregistrer les objectifs</button></div>
      </form>
    </Modal>
  );
}
