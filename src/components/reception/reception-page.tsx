import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, ClipboardCheck, FileCheck2, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead, isSupervisor } from "@/lib/roles";
import { caseLabel, dateTime } from "@/lib/inspections";
import { receptionStage, stageLabels, type ReceptionStage } from "@/lib/reception";
import type { Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate, dateLabel } from "@/components/workshop-shared";
import { OpenedInspection } from "@/components/inspections/inspections-page";
import { errorText, startInspection, useInspectionList } from "@/components/inspections/use-inspection";
import { CaseFollowup } from "@/components/pilotage/case-followup";
import { ReasonDialog } from "@/components/pilotage/reason-dialog";
import { useNames } from "@/components/pilotage/people";
import { Intake } from "./intake";

export type ReceptionSearch = { case?: string | undefined; plate?: string | undefined };

export function ReceptionPage({ search }: { search: ReceptionSearch }) {
  const w = useWorkshop();
  const allowed = DEMO_BUILD || isSupervisor(w.role);
  return (
    <WorkshopShell>
      {!allowed ? (
        <div className="empty-state"><ShieldCheck size={38} /><h1>Accès réservé</h1><p>La réception est réservée à l’accueil, au chef d’atelier et à l’administration.</p></div>
      ) : search.case && !DEMO_BUILD ? <Follow key={search.case} id={search.case} /> : <Start plate={search.plate ?? ""} />}
    </WorkshopShell>
  );
}

function Steps({ current }: { current: number }) {
  return (
    <ol className="rec-steps" aria-label="Étapes de la réception">
      {["Véhicule et client", "État des lieux signé", "Transmission à l’atelier"].map((label, i) => (
        <li key={label} className={i < current ? "done" : i === current ? "active" : ""} aria-current={i === current ? "step" : undefined}><span>{i < current ? <Check size={14} /> : i + 1}</span>{label}</li>
      ))}
    </ol>
  );
}

/** État de réception de chaque dossier présent, à partir des fiches enregistrées. */
export function useReceptions() {
  const w = useWorkshop();
  const list = useInspectionList(!DEMO_BUILD && isSupervisor(w.role));
  const of = (c: Case) => {
    const own = (list.data ?? []).filter((i) => i.case_id === c.id && i.kind === "reception");
    const signed = own.find((i) => i.status === "signe");
    const draft = own.find((i) => i.status === "brouillon");
    return { signed, draft, stage: receptionStage(c, !!signed, !!draft) };
  };
  return { of, loading: list.isLoading, error: list.isError, retry: () => void list.refetch() };
}

function Start({ plate }: { plate: string }) {
  const w = useWorkshop();
  const navigate = useNavigate();
  const receptions = useReceptions();
  const go = (id: string) => (DEMO_BUILD ? w.openCase(id) : void navigate({ to: "/reception", search: { case: id } }));
  const pending = DEMO_BUILD || receptions.loading ? [] : w.data.cases.filter((c) => !c.returned_at).map((c) => ({ c, ...receptions.of(c) })).filter((x) => x.stage !== "terminee");
  const action: Record<ReceptionStage, string> = { "a-commencer": "Faire l’état des lieux", "en-cours": "Reprendre", "a-transmettre": "Transmettre", terminee: "" };
  return (
    <div className="edl rec">
      <div className="page-heading">
        <div><h1>Réception</h1><p>Un seul parcours : véhicule, client, état des lieux, puis transmission à l’atelier.</p></div>
        {!DEMO_BUILD && <Link className="button secondary" to="/etats-des-lieux"><FileCheck2 size={17} /> États des lieux signés</Link>}
      </div>
      <Steps current={0} />
      <Intake key={plate} initial={plate} openCase={(id) => w.openCase(id)} received={go} />
      {receptions.error && <p className="form-hint">Les réceptions en cours n’ont pas pu être chargées. <button className="text-button" onClick={receptions.retry}>Réessayer</button></p>}
      {pending.length > 0 && (
        <section className="section-card" aria-label="Réceptions à terminer">
          <h2>Réceptions à terminer <span className="count-chip">{pending.length}</span></h2>
          <ul className="edl-list">
            {pending.map(({ c, stage }) => (
              <li key={c.id}>
                <div><Plate value={c.plate} /></div>
                <div><b>{c.brand} {c.model}</b><span>{c.client_name}{c.number ? ` · ${caseLabel(c.number)}` : ""} · entré le {dateLabel(c.entry_date)}</span></div>
                <div className="edl-state"><span className="badge warning">{stageLabels[stage]}</span></div>
                <div className="edl-row"><button type="button" className="button primary" onClick={() => go(c.id)}>{action[stage]} <ArrowRight size={16} /></button></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Follow({ id }: { id: string }) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const name = useNames();
  const receptions = useReceptions();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [viewing, setViewing] = useState(false);
  const c = w.data.cases.find((x) => x.id === id);
  if (!c || receptions.loading) return <p className="empty-small">{w.loading || receptions.loading ? "Chargement de la réception…" : "Ce dossier est introuvable."}</p>;
  if (receptions.error) return <p className="empty-small">L’état des lieux n’a pas pu être chargé. <button className="button secondary" onClick={receptions.retry}>Réessayer</button></p>;
  const { draft, signed, stage } = receptions.of(c);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["inspections"] }), qc.invalidateQueries({ queryKey: ["reception", id] }), qc.invalidateQueries({ queryKey: ["atelier"] })]);
  const leave = () => void navigate({ to: "/reception", search: {} });

  async function start() {
    setBusy(true);
    try {
      await startInspection(id, "reception");
      await refresh();
    } catch (e) {
      toast.error(errorText(e, "L’état des lieux n’a pas pu être créé"));
    } finally {
      setBusy(false);
    }
  }
  const attempt = async (p: Promise<void>) => p.then(() => true, () => false);

  if (draft || (signed && viewing))
    return (
      <>
        <Steps current={1} />
        <OpenedInspection key={(draft ?? signed)!.id} id={(draft ?? signed)!.id} close={() => { void refresh(); if (viewing) setViewing(false); else leave(); }} open={() => void refresh()} />
      </>
    );
  return (
    <div className="edl rec">
      <div className="page-heading">
        <div><h1>Réception du véhicule</h1><p><Plate value={c.plate} /> {c.brand} {c.model} · {c.client_name}{c.number ? ` · Dossier ${caseLabel(c.number)}` : ""}</p></div>
        <button type="button" className="button secondary" onClick={leave}>Autre véhicule</button>
      </div>
      <Steps current={stage === "terminee" ? 3 : stage === "a-transmettre" ? 2 : 1} />
      {stage === "a-commencer" && (
        <section className="section-card rec-action">
          <ClipboardCheck size={26} />
          <div><h2>État des lieux d’entrée</h2><p>Obligatoire avant le début des travaux : dommages, photos et signature du client.</p></div>
          <button type="button" className="button primary" disabled={busy} onClick={() => void start()}>{busy ? "Ouverture…" : "Faire l’état des lieux"} <ArrowRight size={17} /></button>
          {isLead(w.role) && <button type="button" className="text-button" onClick={() => setAsking(true)}>Continuer sans état des lieux (dérogation)</button>}
        </section>
      )}
      {stage !== "a-commencer" && (
        <div className="dos-note ok">
          <FileCheck2 size={20} />
          <div>
            <b>{signed ? "État des lieux signé" : "État des lieux dispensé"}</b>
            <p>{signed ? `Le ${dateTime(signed.signed_at ?? "")} · version ${signed.version}` : `${c.reception_waiver_reason}${c.reception_waived_by ? ` · ${name(c.reception_waived_by)}` : ""}`}</p>
          </div>
          {signed && <button type="button" className="button secondary small" onClick={() => setViewing(true)}>Voir la fiche et le PDF</button>}
        </div>
      )}
      {stage === "a-transmettre" && (
        <section className="section-card">
          <h2>Transmettre à l’atelier</h2>
          <p className="edl-help">{c.reason}</p>
          <CaseFollowup c={c} />
          <div className="rec-submit"><button type="button" className="button primary" disabled={w.busy} onClick={() => void attempt(w.run(() => supabase.rpc("send_to_workshop", { p_case: id }), null, "Véhicule transmis à l’atelier"))}><Send size={17} /> Transmettre à l’atelier</button></div>
        </section>
      )}
      {stage === "terminee" && (
        <section className="section-card rec-action">
          <Check size={26} />
          <div><h2>Réception terminée</h2><p>{c.sent_to_workshop_by ? `Transmis à l’atelier le ${dateTime(c.sent_to_workshop_at ?? "")} par ${name(c.sent_to_workshop_by)}. ` : ""}Le chef d’atelier est prévenu.</p></div>
          <button type="button" className="button primary" onClick={() => w.openCase(id)}>Ouvrir le dossier <ArrowRight size={17} /></button>
        </section>
      )}
      {asking && (
        <ReasonDialog title="Travaux sans état des lieux d’entrée" description="À réserver aux situations exceptionnelles : sans fiche signée, l’état du véhicule à l’arrivée ne pourra pas être prouvé. Le motif et votre nom sont inscrits au dossier." label="Motif" confirm="Autoriser les travaux" min={5} busy={w.busy}
          onConfirm={(reason) => attempt(w.run(() => supabase.rpc("waive_reception", { p_case: id, p_reason: reason }), null, "Dérogation enregistrée"))} close={() => setAsking(false)} />
      )}
    </div>
  );
}
