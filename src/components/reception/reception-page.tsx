import { useState } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, ClipboardCheck, FileCheck2, Plus, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isSupervisor } from "@/lib/roles";
import { caseLabel, dateTime } from "@/lib/inspections";
import { quoteStateLabels, receptionSlot, receptionStage, stageLabels } from "@/lib/reception";
import { NO_RECEPTION, type Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate } from "@/components/workshop-shared";
import { OpenedInspection } from "@/components/inspections/inspections-page";
import { errorText, startInspection, useInspectionList } from "@/components/inspections/use-inspection";
import { CaseFollowup } from "@/components/pilotage/case-followup";
import { useNames } from "@/components/pilotage/people";
import { ReceiveButton, visitLabel } from "./gate";

export type ReceptionSearch = { case?: string | undefined; plate?: string | undefined };

export function ReceptionPage({ search }: { search: ReceptionSearch }) {
  const w = useWorkshop();
  const allowed = DEMO_BUILD || isSupervisor(w.role);
  // Ancien lien « réceptionner cette plaque » : on commence désormais par le dossier et son devis.
  if (search.plate && !search.case) return <Navigate to="/dossiers/nouveau" search={{ plate: search.plate }} replace />;
  return (
    <WorkshopShell>
      {!allowed ? (
        <div className="empty-state"><ShieldCheck size={38} /><h1>Accès réservé</h1><p>La réception est réservée à l’accueil, au chef d’atelier et à l’administration.</p></div>
      ) : search.case && !DEMO_BUILD ? <Follow key={search.case} id={search.case} /> : <Start />}
    </WorkshopShell>
  );
}

function Steps({ current }: { current: number }) {
  return (
    <ol className="rec-steps" aria-label="Étapes de la réception">
      {["Devis accepté", "État des lieux signé", "Transmission à l’atelier"].map((label, i) => (
        <li key={label} className={i < current ? "done" : i === current ? "active" : ""} aria-current={i === current ? "step" : undefined}><span>{i < current ? <Check size={14} /> : i + 1}</span>{label}</li>
      ))}
    </ol>
  );
}

/** Réceptions des dossiers ouverts, à partir des devis et des fiches enregistrées. */
function useReceptions() {
  const w = useWorkshop();
  const list = useInspectionList(!DEMO_BUILD && isSupervisor(w.role));
  const of = (c: Case) => {
    const own = (list.data ?? []).filter((i) => i.case_id === c.id && i.kind === "reception");
    const signed = own.find((i) => i.status === "signe");
    const draft = own.find((i) => i.status === "brouillon");
    return { signed, draft, stage: receptionStage(c, !!draft) };
  };
  return { of, loading: list.isLoading, error: list.isError, retry: () => void list.refetch() };
}

function Start() {
  const w = useWorkshop();
  const navigate = useNavigate();
  const receptions = useReceptions();
  const go = (id: string) => (DEMO_BUILD ? w.openCase(id) : void navigate({ to: "/reception", search: { case: id } }));
  const rows = receptions.loading ? [] : w.data.cases.filter((c) => !c.returned_at && !c.closed_at).map((c) => ({ c, ...receptions.of(c) })).filter((x) => x.stage !== "terminee").sort((a, b) => (a.c.reception_at ?? "9999").localeCompare(b.c.reception_at ?? "9999"));
  const of = (...stages: string[]) => rows.filter((x) => stages.includes(x.stage));
  const groups = [
    { title: "Véhicules à réceptionner", hint: "Devis accepté : le véhicule peut entrer à l’atelier.", list: of("en-cours", "a-recevoir", "a-planifier"), empty: "Aucun véhicule attendu avec un devis accepté." },
    { title: "À transmettre à l’atelier", hint: "", list: of("a-transmettre"), empty: "" },
    { title: "Réception impossible pour l’instant", hint: NO_RECEPTION, list: of("devis"), empty: "" },
  ];
  return (
    <div className="edl rec">
      <div className="page-heading">
        <div><h1>Réception</h1><p>Un véhicule entre à l’atelier quand son devis est accepté : état des lieux signé, puis transmission.</p></div>
        <div className="edl-row">
          {!DEMO_BUILD && <Link className="button secondary" to="/etats-des-lieux"><FileCheck2 size={17} /> États des lieux signés</Link>}
          <Link className="button primary" to="/dossiers/nouveau"><Plus size={18} /> Nouveau dossier</Link>
        </div>
      </div>
      {receptions.error && <p className="form-hint">Les réceptions en cours n’ont pas pu être chargées. <button className="text-button" onClick={receptions.retry}>Réessayer</button></p>}
      {groups.map((g) => (g.list.length > 0 || g.empty) && (
        <section className="section-card" aria-label={g.title} key={g.title}>
          <h2>{g.title} <span className="count-chip">{g.list.length}</span></h2>
          {g.hint && g.list.length > 0 && <p className="edl-help">{g.hint}</p>}
          {g.list.length ? (
            <ul className="edl-list">
              {g.list.map(({ c, stage }) => {
                const slot = receptionSlot(c);
                return (
                  <li key={c.id}>
                    <div><Plate value={c.plate} /></div>
                    <div><b>{c.brand} {c.model}</b><span>{c.client_name}{c.number ? ` · ${caseLabel(c.number)}` : ""}{c.quote_reference ? ` · devis ${c.quote_reference}` : ""}</span></div>
                    <div className="edl-state">
                      <span className={`badge ${stage === "devis" ? "neutral" : "warning"}`}>{stage === "devis" ? `Devis : ${quoteStateLabels[c.quote_state ?? "aucun"].toLowerCase()}` : stageLabels[stage]}</span>
                      {c.reception_at && <span className={`badge ${slot === "confirme" ? "success" : slot === "bloque" ? "warning" : "neutral"}`}>{slot === "bloque" ? "Rendez-vous bloqué" : slot === "provisoire" ? "Provisoire" : "Prévue"} · {visitLabel(c.reception_at)}</span>}
                    </div>
                    <div className="edl-row">
                      {stage === "devis" ? <><button type="button" className="button secondary" onClick={() => w.openCase(c.id)}>Voir le devis</button><ReceiveButton c={c} primary={false} /></>
                        : stage === "a-transmettre" || stage === "en-cours" ? <button type="button" className="button primary" onClick={() => go(c.id)}>{stage === "en-cours" ? "Reprendre la réception" : "Transmettre"} <ArrowRight size={16} /></button>
                          : <>{stage === "a-planifier" && <button type="button" className="button secondary" onClick={() => void navigate({ to: "/dossiers/$id", params: { id: c.id }, search: { onglet: "reception" } })}>Planifier</button>}<ReceiveButton c={c} /></>}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <p className="empty-small">{receptions.loading && !DEMO_BUILD ? "Chargement…" : g.empty}</p>}
        </section>
      ))}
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

  if (stage !== "devis" && (draft || (signed && viewing)))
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
      <Steps current={stage === "terminee" ? 3 : stage === "a-transmettre" ? 2 : stage === "devis" ? 0 : 1} />
      {stage === "devis" && (
        <section className="section-card rec-action">
          <ShieldCheck size={26} />
          <div><h2>Réception impossible</h2><p>{NO_RECEPTION}</p><p>Devis : {quoteStateLabels[c.quote_state ?? "aucun"].toLowerCase()}{draft ? ". L’état des lieux commencé est conservé et pourra être repris après l’accord." : "."}</p></div>
          <button type="button" className="button primary" onClick={() => void navigate({ to: "/dossiers/$id", params: { id }, search: { onglet: "devis" } })}>Voir le devis <ArrowRight size={17} /></button>
        </section>
      )}
      {(stage === "a-planifier" || stage === "a-recevoir") && (
        <section className="section-card rec-action">
          <ClipboardCheck size={26} />
          <div><h2>État des lieux d’entrée</h2><p>Devis {c.quote_reference} accepté{c.quote_validated_at ? ` le ${new Date(c.quote_validated_at).toLocaleDateString("fr-FR")}` : ""}. Le véhicule est réceptionné dès que la fiche est signée : kilométrage, niveau, dommages, photos, clés et objets, signatures.</p></div>
          <button type="button" className="button primary" disabled={busy} onClick={() => void start()}>{busy ? "Ouverture…" : "Commencer la réception"} <ArrowRight size={17} /></button>
        </section>
      )}
      {(stage === "a-transmettre" || stage === "terminee") && (
        <div className="dos-note ok">
          <FileCheck2 size={20} />
          <div>
            <b>{signed ? "État des lieux signé" : "Véhicule déjà présent, sans état des lieux d’entrée"}</b>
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
    </div>
  );
}
