import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Calendar, ClipboardCheck, FileCheck2, FileSearch, FileText, PackagePlus, Plus, Receipt, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead } from "@/lib/roles";
import { caseLabel, dateTime } from "@/lib/inspections";
import type { CaseTab, Facts, Journey, NextAction } from "@/lib/journey";
import { isOpen } from "@/lib/pilotage";
import { workersOf } from "@/lib/planning";
import { quoteLabel, totals, type Quote } from "@/lib/quotes";
import { eur } from "@/lib/parts";
import { plateKey } from "@/lib/registry";
import { isReceived, quoteAccepted, READY, smsStatusLabel, type Case, type Task } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";
import { useQuotes } from "@/components/quotes-provider";
import { DraftDetail, QuoteDetail, QuoteForm, useDrafts, useQuote } from "@/components/quotes-page";
import { CaseParts } from "@/components/parts-page";
import { ExpertiseReports } from "@/components/expertise-reports";
import { Field, payload } from "@/components/workshop-dialogs";
import { Progress, ReadyBadge, dateLabel } from "@/components/workshop-shared";
import { PlanForm, planSummary } from "@/components/plan-form";
import { errorText, startInspection, useInspectionList } from "@/components/inspections/use-inspection";
import { CaseFollowup, ReturnOverride } from "@/components/pilotage/case-followup";
import { useNames } from "@/components/pilotage/people";
import { QualityPanel } from "@/components/pilotage/quality";
import { ReceptionPanel } from "@/components/pilotage/reception";
import { TaskForm, type TaskPrefill } from "@/components/pilotage/task-form";
import { BillingCheck, InvoicesPanel } from "./billing";
import { Documents } from "./documents";
import { EarlyWorkPanel } from "./early-work";
import { ReadyEmailControl } from "./ready-email";
import { QuoteWork, useQuoteWork } from "./quote-work";
import { AcceptQuoteForm } from "./accept-quote";
import { CaseQualityPanel } from "./quality-panel";
import { ClosingPanel, NoFollowUp } from "./closing";
import { TaskCard } from "./task-card";

export type TabContext = {
  c: Case;
  f: Facts;
  j: Journey;
  go: (tab: CaseTab, fiche?: string) => void;
  supervisor: boolean;
  office: boolean;
  technician: boolean;
  /** Action demandée depuis l’en-tête : l’onglet ouvre directement ce qu’il faut. */
  intent: { key: NextAction["key"]; at: number } | null;
  clear: () => void;
};
type Props = { ctx: TabContext };
const useTasks = (c: Case) =>
  useWorkshop().data.tasks.filter((t) => t.case_id === c.id).sort((a, b) => (a.planned_start ?? "9999").localeCompare(b.planned_start ?? "9999"));

export function CaseTabContent({ tab, ctx }: { tab: CaseTab; ctx: TabContext }) {
  const View = { synthese: Summary, reception: Reception, devis: Quotes, interventions: Work, planning: Plan, pieces: Parts, controle: Quality, facturation: Billing, livraison: Delivery, documents: Papers }[tab];
  return <View ctx={ctx} />;
}

function Summary({ ctx: { c, j, go, supervisor } }: Props) {
  const w = useWorkshop();
  const tasks = useTasks(c);
  const [editing, setEditing] = useState(false);
  const previous = w.data.cases.filter((v) => v.id !== c.id && plateKey(v.plate) === plateKey(c.plate));
  return (
    <>
      <section className="section-card">
        <div className="section-row"><h2>Motif de la visite</h2>{supervisor && !c.returned_at && <button type="button" className="text-button" onClick={() => setEditing(!editing)}>{editing ? "Fermer" : "Modifier"}</button>}</div>
        {editing ? (
          <form
            onSubmit={async (e) => {
              const p = payload(e);
              await w.action("case_edit", c.id, p).then(() => setEditing(false), () => undefined);
            }}
          >
            <div className="form-grid">
              <Field label="Nom et prénom du client" name="client_name" required value={c.client_name} />
              <Field label="Téléphone du client" name="phone" type="tel" value={c.phone} />
            </div>
            <label className="form-field"><span>Motif de la visite</span><textarea name="reason" defaultValue={c.reason} maxLength={2000} /></label>
            <label className="form-field"><span>Notes de réception</span><textarea name="notes" defaultValue={c.notes} maxLength={5000} /></label>
            <button className="button primary small" disabled={w.busy}>Enregistrer</button>
          </form>
        ) : (
          <>
            <p>{c.reason || "Aucun motif renseigné."}</p>
            {c.notes && <p className="internal-note">Note interne · {c.notes}</p>}
            <p className="form-hint">{c.mileage.toLocaleString("fr-FR")} km {isReceived(c) ? "à l’entrée" : "déclarés à la création du dossier"}</p>
          </>
        )}
        {previous.length > 0 && (
          <p className="form-hint">Passages précédents : {previous.map((v) => <button key={v.id} type="button" className="text-button" onClick={() => w.openCase(v.id)}>{v.number ? caseLabel(v.number) : ""} du {dateLabel(v.entry_date)}</button>)}</p>
        )}
      </section>
      {supervisor && <CaseQualityPanel c={c} />}
      <CaseFollowup c={c} />
      <section className="section-card">
        <div className="section-row"><h2>Interventions</h2><Progress vehicle={c} tasks={w.data.tasks} /></div>
        {tasks.length ? (
          <ul className="dos-lines">
            {tasks.map((t) => <TaskLine key={t.id} t={t} />)}
          </ul>
        ) : <p className="form-hint">Aucune intervention pour l’instant.</p>}
        <button type="button" className="text-button" onClick={() => go("interventions")}>Voir les interventions et l’équipe <ArrowRight size={14} /></button>
      </section>
      {j.status === READY && <BillingCheck c={c} />}
    </>
  );
}
function TaskLine({ t }: { t: Task }) {
  const w = useWorkshop();
  const name = useNames();
  return (
    <li>
      <button type="button" onClick={() => w.openTask(t.id)}>
        <b>{t.title}</b>
        <span>{workersOf(t).map(name).join(", ") || "Non affectée"} · {t.status === "Terminée" ? "Terminée" : planSummary(t)}</span>
      </button>
      <ReadyBadge task={t} />
      <span className={`badge ${t.status === "Terminée" ? "success" : ["Bloquée", "En attente de pièces"].includes(t.status) ? "warning" : "neutral"}`}>{t.status}</span>
    </li>
  );
}

function useInspectionsOf(c: Case, on: boolean) {
  const list = useInspectionList(on && !DEMO_BUILD);
  const own = (list.data ?? []).filter((i) => i.case_id === c.id);
  const of = (kind: string, status: string) => own.find((i) => i.kind === kind && i.status === status);
  return { of, loading: list.isLoading };
}

function Reception({ ctx: { c, f, go, supervisor } }: Props) {
  const received = isReceived(c);
  const name = useNames();
  const { of } = useInspectionsOf(c, supervisor);
  const signed = of("reception", "signe");
  return (
    <>
      {!DEMO_BUILD && supervisor && !c.returned_at && (received ? !c.sent_to_workshop_at : quoteAccepted(c)) && (
        <section className="dos-note warn">
          <ClipboardCheck size={20} />
          <div><b>{received ? "Véhicule à transmettre à l’atelier" : "État des lieux d’entrée à faire"}</b><p>{received ? "La réception est prête à être terminée." : "À l’arrivée du véhicule. Il est réceptionné dès que la fiche est signée."}</p></div>
          <Link className="button primary small" to="/reception" search={{ case: c.id }}>Continuer la réception <ArrowRight size={15} /></Link>
        </section>
      )}
      {received && <section className="dos-note ok"><FileCheck2 size={20} /><div><b>{c.reception_origin === "historique" ? "Véhicule présent avant la règle « devis accepté avant réception »" : `Véhicule réceptionné sur le devis ${c.quote_reference}`}</b><p>{c.received_at ? dateTime(c.received_at) : "Date d’entrée non enregistrée"}{c.received_by ? ` · par ${name(c.received_by)}` : ""}</p></div></section>}
      {received && f.reception === "dispense" && c.reception_waived_at && (
        <section className="dos-note"><FileCheck2 size={20} /><div><b>Travaux autorisés sans état des lieux d’entrée</b><p>{c.reception_waiver_reason}{c.reception_waived_by ? ` · ${name(c.reception_waived_by)}` : ""} · {dateTime(c.reception_waived_at)}</p></div></section>
      )}
      <section className="section-card">
        <div className="section-row"><h2>État du véhicule à l’arrivée</h2>{signed && <button type="button" className="button secondary small" onClick={() => go("reception", signed.id)}><FileText size={15} /> Fiche signée et PDF</button>}</div>
        <ReceptionPanel caseId={c.id} />
      </section>
    </>
  );
}

function Quotes({ ctx: { c, f, go, office, intent, clear } }: Props) {
  const s = useQuotes();
  const name = useNames();
  const early = useTasks(c).filter((t) => t.before_quote);
  const [form, setForm] = useState<{ row: Quote | null; assistant?: string } | null>(intent?.key === "devis" ? { row: null } : null);
  const [openId, setOpenId] = useState<string | undefined>(["accord", "envoyer", "version"].includes(intent?.key ?? "") ? (f.quote?.id ?? f.current?.id) : undefined);
  const [external, setExternal] = useState(false);
  const open = useQuote(openId);
  const list = useQuery({
    queryKey: ["quotes", "case", c.id],
    enabled: !DEMO_BUILD && office,
    queryFn: async () => {
      const r = await supabase.from("quotes").select("*").eq("case_id", c.id).order("created_at", { ascending: false });
      if (r.error) throw new Error(r.error.message);
      return r.data as unknown as Quote[];
    },
  });
  const quotes = DEMO_BUILD ? s.demoQuotes.filter((q) => q.case_id === c.id) : (list.data ?? []);
  const received = isReceived(c);
  const accepted = quoteAccepted(c);
  const editable = s.canWrite && !c.returned_at && !c.closed_at;
  // Avant la réception, un dossier n’a qu’un devis à la fois : on le complète ou on en prépare une nouvelle version.
  const single = !received && ["brouillon", "finalise", "envoye", "accepte", "expire", "refuse"].includes(c.quote_state ?? "");
  return (
    <>
      <EarlyWorkPanel c={c} />
      {early.length > 0 && (
        <section className="section-card"><h2>Diagnostic et démontage</h2><ul className="dos-lines">{early.map((t) => <TaskLine key={t.id} t={t} />)}</ul>{early.filter((t) => t.notes).map((t) => <p key={t.id} className="internal-note">{t.title} · {t.notes}</p>)}</section>
      )}
      {accepted || (received && c.quote_validated_at) ? (
        <section className="dos-note ok">
          <ShieldCheck size={20} />
          <div><b>Devis {c.quote_reference} accepté</b><p>{new Date(c.quote_validated_at!).toLocaleString("fr-FR")} · {c.quote_method} · enregistré par {name(c.quote_validated_by)}</p></div>
          <button type="button" className="text-button" onClick={() => go("interventions")}>Voir les interventions <ArrowRight size={14} /></button>
        </section>
      ) : (
        <section className={`dos-note ${f.declined ? "warn" : ""}`}><FileText size={20} /><div><b>{f.declined ? "Devis refusé par le client" : "Devis en attente d’accord"}</b><p>{f.declined ? received ? "Le véhicule peut être remonté puis rendu sans réparation. Un nouveau devis reste possible." : "Préparez une nouvelle version, ou classez le dossier sans suite." : "Le véhicule est réceptionné après l’accord du client sur le devis."}</p></div></section>
      )}
      {office ? (
        <section className="section-card">
          <div className="section-row">
            <h2>Devis du dossier</h2>
            {editable && <div className="dos-buttons">
              <button type="button" className={`button ${quotes.length ? "secondary" : "primary"} small`} onClick={() => setForm({ row: null })} disabled={single} title={single ? "Ouvrez le devis existant pour le modifier ou en préparer une nouvelle version" : undefined}><Plus size={15} /> {received && accepted ? "Devis complémentaire" : "Nouveau devis"}</button>
              <button type="button" className="button secondary small" disabled={single} onClick={() => setForm({ row: null, assistant: "expertise" })}><FileSearch size={15} /> Importer une expertise</button>
            </div>}
          </div>
          {list.isError && <p className="form-hint">Les devis n’ont pas pu être chargés.</p>}
          {quotes.length ? (
            <ul className="dos-lines">
              {quotes.map((q) => (
                <li key={q.id}>
                  <button type="button" onClick={() => setOpenId(q.id)}><b>{q.number} · {eur(totals(q.lines, q.vat_rate).ttc)} TTC{q.kind === "complementaire" ? " · complémentaire" : ""}</b><span>Créé le {new Date(q.created_at).toLocaleDateString("fr-FR")}{q.sent_at ? ` · envoyé le ${new Date(q.sent_at).toLocaleDateString("fr-FR")}` : ""} · {q.lines.length} ligne(s){q.accepted_at ? ` · accepté le ${new Date(q.accepted_at).toLocaleDateString("fr-FR")}` : ""}{q.closed_reason ? ` · ${q.closed_reason}` : ""}</span></button>
                  <span className={`quote-status s-${quoteLabel(q)}`}>{quoteLabel(q)}</span>
                </li>
              ))}
            </ul>
          ) : !list.isLoading && <p className="form-hint">{editable ? "Aucun devis. Créez-le ici : client et véhicule sont déjà remplis." : "Aucun devis pour ce dossier."}</p>}
          {editable && !DEMO_BUILD && !single && (
            <details className="pil-more" open={external} onToggle={(e) => setExternal(e.currentTarget.open)}>
              <summary>Devis fait dans un autre logiciel</summary>
              <p className="form-hint">Le devis entre dans le dossier avec sa référence, son montant et l’accord du client.</p>
              <AcceptQuoteForm external caseId={c.id} customer={c.client_name} submit={(p) => s.act("external", null, p).then((id) => { setExternal(false); return id; })} />
            </details>
          )}
        </section>
      ) : !accepted && !f.declined && <p className="form-hint">Le service administratif prépare et valide le devis.</p>}
      <NoFollowUp c={c} />
      {office && <details className="pil-more dos-fold"><summary>Rapports d’expertise</summary><ExpertiseReports caseId={c.id} /></details>}
      {open && !form && <QuoteDetail q={open} close={() => { setOpenId(undefined); clear(); }} edit={() => setForm({ row: open })} opened={setOpenId} toDraft={() => { setOpenId(undefined); go("facturation"); }} />}
      {form && s.canWrite && !s.loading && <QuoteForm row={form.row} initialCase={c.id} assistant={form.assistant} close={() => { setForm(null); clear(); }} />}
    </>
  );
}

function Work({ ctx: { c, supervisor, intent, clear } }: Props) {
  const w = useWorkshop();
  const tasks = useTasks(c);
  const lead = DEMO_BUILD || isLead(w.role);
  const [add, setAdd] = useState<boolean | TaskPrefill>(false);
  const work = useQuoteWork(c, supervisor);
  const received = isReceived(c);
  const early = !quoteAccepted(c) && !(received && c.quote_validated_at);
  const canAdd = supervisor && !c.returned_at && !c.closed_at && (!early || (received && !!c.authorizations?.length));
  const unassigned = tasks.filter((t) => isOpen(t) && !workersOf(t).length);
  const showAdd = add || (intent?.key === "creer" && !work.loading && !work.lines.length && !tasks.length);
  return (
    <>
      {work.todo.length > 0 && !c.returned_at && <QuoteWork key={work.todo.map((l) => `${l.quote_id}${l.line}`).join()} c={c} lines={work.lines} tasks={tasks} lead={lead} />}
      {!received && !early && <section className="dos-note"><ClipboardCheck size={20} /><div><b>Travaux préparés, véhicule pas encore réceptionné</b><p>Vous pouvez répartir et planifier. Aucune intervention ne démarre et aucun temps n’est compté avant la réception.</p></div></section>}
      <CaseFollowup c={c} />
      {early && !canAdd && <EarlyWorkPanel c={c} />}
      {lead && unassigned.length > 0 && <div className="dos-note warn"><div><b>{unassigned.length} intervention(s) sans technicien</b><p>{unassigned.map((t) => t.title).join(", ")}</p></div><button type="button" className="button primary small" onClick={() => w.openAssign(unassigned[0]!.id)}>Affecter</button></div>}
      {tasks.map((t) => <TaskCard key={t.id} task={t} canEdit={!c.returned_at && (supervisor || workersOf(t).includes(w.user?.id ?? ""))} />)}
      {!tasks.length && !work.todo.length && <div className="empty-small">{early ? "Les interventions se créent après l’accord du client sur le devis." : "Aucune intervention. Ajoutez les travaux prévus au devis."}</div>}
      {canAdd && !showAdd && <button type="button" className="button secondary dashed" onClick={() => setAdd(true)}><Plus size={16} /> {early ? "Ajouter un diagnostic ou un démontage" : "Ajouter une intervention"}</button>}
      {canAdd && showAdd && (
        <section className="section-card"><div className="section-row"><h2>Nouvelle intervention</h2><button type="button" className="text-button" onClick={() => { setAdd(false); clear(); }}>Fermer</button></div>
          <TaskForm caseId={c.id} {...(typeof add === "object" ? { prefill: add } : {})} onDone={() => { setAdd(false); clear(); }} />
        </section>
      )}
      {supervisor && received && c.quote_validated_at && !c.returned_at && !DEMO_BUILD && (
        <details className="pil-more dos-fold"><summary>Créer une intervention depuis un dommage relevé à la réception</summary><ReceptionPanel caseId={c.id} onCreate={setAdd} /></details>
      )}
    </>
  );
}

function Plan({ ctx: { c, supervisor, intent, clear } }: Props) {
  const name = useNames();
  const tasks = useTasks(c);
  const open = tasks.filter(isOpen);
  const [editing, setEditing] = useState(intent?.key === "planifier" ? open.find((t) => !t.planned_start)?.id : undefined);
  return (
    <section className="section-card">
      <div className="section-row"><h2>Planning du véhicule</h2>{supervisor && <Link className="button secondary small" to="/atelier" search={{ vue: "collaborateurs", affichage: "calendrier" }}><Calendar size={15} /> Planning de l’atelier</Link>}</div>
      {!tasks.length && <p className="form-hint">Aucune intervention à planifier.</p>}
      <ul className="dos-lines">
        {tasks.map((t) => (
          <li key={t.id} className={editing === t.id ? "open" : ""}>
            <div><b>{t.title}</b><span>{t.status === "Terminée" ? `Terminée${t.finished_at ? ` le ${dateTime(t.finished_at)}` : ""}` : planSummary(t)} · {workersOf(t).map(name).join(", ") || "Non affectée"}</span></div>
            {supervisor && !c.returned_at && isOpen(t) && <button type="button" className={t.planned_start ? "text-button" : "button primary small"} onClick={() => setEditing(editing === t.id ? undefined : t.id)}>{editing === t.id ? "Fermer" : t.planned_start ? "Déplacer" : "Planifier"}</button>}
            {editing === t.id && <PlanForm task={t} onDone={() => { setEditing(open.find((x) => !x.planned_start && x.id !== t.id)?.id); clear(); }} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Parts({ ctx: { c, supervisor } }: Props) {
  const tasks = useTasks(c);
  return (
    <>
      <CaseParts caseId={c.id} tasks={tasks} closed={!!c.returned_at} />
      {supervisor && <p><Link className="text-button" to="/pieces"><PackagePlus size={14} /> Commandes, stock et fournisseurs</Link></p>}
    </>
  );
}

function Quality({ ctx: { c, j, go } }: Props) {
  const tasks = useTasks(c);
  const open = tasks.filter(isOpen);
  const ready = ["En attente de contrôle qualité", READY].includes(j.status);
  return (
    <>
      {!ready && !c.returned_at && (
        <section className="dos-note"><ShieldCheck size={20} /><div><b>Le contrôle se fait à la fin des travaux</b><p>{open.length ? `${open.length} intervention(s) à terminer : ${open.map((t) => t.title).join(", ")}` : "Aucune réparation enregistrée."}</p></div><button type="button" className="text-button" onClick={() => go("interventions")}>Voir les interventions</button></section>
      )}
      <QualityPanel c={c} />
      {c.returned_at && c.quality_checked_at && <section className="dos-note ok"><ShieldCheck size={20} /><div><b>Contrôle conforme</b><p>{dateTime(c.quality_checked_at)}{c.quality_notes ? ` · ${c.quality_notes}` : ""}</p></div></section>}
    </>
  );
}

const clearOf = (f: TabContext["f"]) => !!f.billing && !f.billing.to_invoice && !f.billing.unpaid && !f.billing.insurance_pending;
function Billing({ ctx: { c, f, office, intent, clear } }: Props) {
  const s = useQuotes();
  const drafts = useDrafts();
  const own = drafts.rows.filter((d) => d.case_id === c.id);
  const [openDraft, setOpenDraft] = useState<string | null>(null);
  const [form, setForm] = useState<{ row: (typeof own)[number] | null } | null>(null);
  const accepted = useQuery({
    queryKey: ["quotes", "case-accepted", c.id],
    enabled: !DEMO_BUILD && s.canWrite,
    queryFn: async () => {
      const r = await supabase.from("quotes").select("id,number").eq("case_id", c.id).eq("status", "Accepté");
      if (r.error) throw new Error(r.error.message);
      return r.data;
    },
  });
  const quotes = DEMO_BUILD ? s.demoQuotes.filter((q) => q.case_id === c.id && q.status === "Accepté") : (accepted.data ?? []);
  const free = quotes.filter((q) => !own.some((d) => d.quote_id === q.id));
  const wanted = intent?.key === "facture" && openDraft === null && !form ? own[0] : undefined;
  const draft = own.find((d) => d.id === openDraft) ?? wanted;
  const closeDraft = () => { setOpenDraft(""); clear(); };
  return (
    <>
      <ClosingPanel c={c} clear={clearOf(f)} />
      <BillingCheck c={c} />
      {s.canWrite && (own.length > 0 || free.length > 0 || !f.billing?.invoices) && (
        <section className="section-card">
          <h2>Facture à émettre</h2>
          <ul className="dos-lines">
            {own.map((d) => <li key={d.id}><button type="button" onClick={() => setOpenDraft(d.id)}><b>Facture brouillon · {eur(totals(d.lines, d.vat_rate).ttc)} TTC</b><span>{d.quote_number ? `Issue du devis ${d.quote_number}` : "Sans devis"} · à vérifier puis émettre</span></button><button type="button" className="button primary small" onClick={() => setOpenDraft(d.id)}>Vérifier et émettre</button></li>)}
            {free.map((q) => <li key={q.id}><div><b>Devis {q.number} accepté</b><span>La facture reprend ses lignes et la prise en charge de l’assurance.</span></div><button type="button" className="button primary small" disabled={s.busy} onClick={async () => { try { setOpenDraft(await s.actDraft("from_quote", q.id)); } catch { /* erreur déjà affichée */ } }}><Receipt size={15} /> Préparer la facture</button></li>)}
          </ul>
          {!own.length && !free.length && <p className="form-hint">Aucun devis accepté dans l’application.</p>}
          <button type="button" className="text-button" onClick={() => setForm({ row: null })}><Plus size={14} /> Facture sans devis</button>
        </section>
      )}
      <section className="section-card">
        <h2>Factures et règlements</h2>
        <InvoicesPanel c={c} />
        {office && !s.canWrite && <p className="form-hint">Consultation : le service administratif émet les factures et enregistre les règlements.</p>}
      </section>
      {draft && !form && <DraftDetail d={draft} close={closeDraft} edit={() => setForm({ row: draft })} />}
      {form && !s.loading && <QuoteForm kind="invoice" row={form.row} initialCase={c.id} close={() => setForm(null)} onSaved={(id) => { setForm(null); setOpenDraft(id); }} />}
    </>
  );
}

function Delivery({ ctx: { c, f, j, go, supervisor } }: Props) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const tasks = useTasks(c);
  const { of } = useInspectionsOf(c, supervisor);
  const [busy, setBusy] = useState(false);
  const draft = of("restitution", "brouillon"), signed = of("restitution", "signe");
  const ready = j.status === READY;
  const possible = ready || !!c.return_override_at || (f.declined && tasks.every((t) => !isOpen(t)));
  async function exit() {
    setBusy(true);
    try {
      const id = draft?.id ?? (await startInspection(c.id, "restitution"));
      await qc.invalidateQueries({ queryKey: ["inspections"] });
      go("livraison", id);
    } catch (e) {
      toast.error(errorText(e, "L’état des lieux de sortie n’a pas pu être ouvert"));
      setBusy(false);
    }
  }
  async function entry() {
    setBusy(true);
    try {
      const id = await startInspection(c.id, "reception");
      await qc.invalidateQueries({ queryKey: ["inspections"] });
      go("livraison", id);
    } catch (e) {
      toast.error(errorText(e, "L’état des lieux n’a pas pu être ouvert"));
      setBusy(false);
    }
  }
  if (!isReceived(c)) return <section className="dos-note"><ClipboardCheck size={20} /><div><b>Le véhicule n’est pas à l’atelier</b><p>La restitution concerne un véhicule réceptionné.</p></div></section>;
  return (
    <>
      <ClosingPanel c={c} clear={clearOf(f)} />
      <BillingCheck c={c} />
      {tasks.some((t) => !t.before_quote) && <ReturnOverride c={c} />}
      {signed && <section className="dos-note ok"><FileCheck2 size={20} /><div><b>État des lieux de sortie signé</b><p>{dateTime(signed.signed_at ?? "")}{c.returned_at ? " · véhicule rendu au client" : ""}</p></div><button type="button" className="button secondary small" onClick={() => go("livraison", signed.id)}>Fiche signée et PDF</button></section>}
      {!c.returned_at && (
        <section className="section-card rec-action">
          <ClipboardCheck size={26} />
          <div>
            <h2>{possible ? "Rendre le véhicule" : "Le véhicule n’est pas encore prêt"}</h2>
            <p>{!possible ? (j.next ? `Prochaine étape : ${j.next.label.toLowerCase()}.` : "") : c.return_override_at ? "Restitution par dérogation ; les chronomètres encore ouverts seront arrêtés." : f.reception === "dispense" ? "Ce véhicule n’a pas d’état des lieux d’entrée : faites-le signer maintenant, ou demandez à l’administrateur une restitution par dérogation." : f.declined ? "Devis refusé : état des lieux de sortie et signature du client, sans contrôle qualité ni facture." : "État des lieux de sortie, puis signature du client. Le contrôle qualité est déjà validé."}</p>
          </div>
          {possible && !DEMO_BUILD && !c.return_override_at && f.reception === "dispense" && <button type="button" className="button primary" disabled={busy} onClick={() => void entry()}>Faire l’état des lieux d’entrée <ArrowRight size={17} /></button>}
          {possible && !DEMO_BUILD && f.reception !== "dispense" && !signed && <button type="button" className="button primary" disabled={busy} onClick={() => void exit()}>{busy ? "Ouverture…" : draft ? "Reprendre l’état des lieux de sortie" : "Faire l’état des lieux de sortie"} <ArrowRight size={17} /></button>}
          {possible && (DEMO_BUILD || c.return_override_at || (signed && f.reception !== "dispense")) && <button type="button" className="button secondary" disabled={w.busy} onClick={() => { if (window.confirm("Confirmer la restitution du véhicule au client ?")) w.action("return", c.id, {}).catch(() => undefined); }}>Enregistrer la restitution</button>}
        </section>
      )}
      {!DEMO_BUILD && (ready || c.returned_at) && tasks.length > 0 && <ReadyEmailControl caseId={c.id} returned={!!c.returned_at} />}
    </>
  );
}

function Papers({ ctx: { c, office, j } }: Props) {
  const w = useWorkshop();
  const name = useNames();
  const events = w.data.events.filter((e) => e.case_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const sms = w.data.sms.filter((s) => s.case_id === c.id);
  return (
    <>
      <section className="section-card"><Documents caseId={c.id} canUpload={office} /></section>
      <section className="section-card">
        <h2>Historique</h2>
        <div className="timeline">
          {events.map((e) => <div className="timeline-item" key={e.id}><span className="timeline-dot" /><b>{e.title}</b><span>{new Date(e.created_at).toLocaleString("fr-FR")}{e.actor_id ? ` · ${name(e.actor_id)}` : ""}</span></div>)}
          {!events.some((e) => /^(Véhicule enregistré|Dossier créé)/.test(e.title)) && <div className="timeline-item"><span className="timeline-dot" /><b>Dossier créé</b><span>{new Date(c.created_at).toLocaleString("fr-FR")}</span></div>}
        </div>
      </section>
      <details className="pil-more dos-fold">
        <summary>SMS simulés ({sms.length})</summary>
        <p className="form-hint">Aucun SMS réel n’est envoyé.</p>
        {sms.map((s) => <div className="sms-card" key={s.id}><div><b>{smsStatusLabel(s.status)}</b><span>{new Date(s.created_at).toLocaleString("fr-FR")} · {s.automatic ? "Automatique" : "Relance manuelle"}</span></div><p>{s.body}</p></div>)}
        {office && [READY, "Restitué"].includes(j.status) && <button type="button" className="button secondary small" onClick={() => { if (window.confirm("Enregistrer une relance manuelle de SMS simulé ?")) w.action("sms_retry", c.id, {}).catch(() => undefined); }}>Enregistrer une relance de SMS simulé</button>}
      </details>
    </>
  );
}
