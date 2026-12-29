import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, Calendar, FolderSearch, Phone, User, UserCog } from "lucide-react";
import { DEMO_BUILD } from "@/lib/demo";
import { isOffice, isSupervisor, isTechnician, roleLabels } from "@/lib/roles";
import { caseLabel } from "@/lib/inspections";
import { canDo, caseTabs, journey, needLabels, type CaseTab, type NextAction } from "@/lib/journey";
import type { Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate, PriorityBadge, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { OpenedInspection } from "@/components/inspections/inspections-page";
import { useNames } from "@/components/pilotage/people";
import { JourneyBar } from "./journey-bar";
import { useFacts } from "./use-facts";
import { ReceptionGate, visitLabel } from "@/components/reception/gate";
import { isReceived } from "@/lib/workshop";
import { CaseTabContent, type TabContext } from "./case-tabs";

export type CaseSearch = { onglet?: CaseTab | undefined; fiche?: string | undefined };

export function CasePage({ id, search }: { id: string; search: CaseSearch }) {
  return (
    <WorkshopShell>
      <Content key={id} id={id} search={search} />
    </WorkshopShell>
  );
}

function Content({ id, search }: { id: string; search: CaseSearch }) {
  const w = useWorkshop();
  const c = w.data.cases.find((x) => x.id === id);
  const facts = useFacts(c ? [c] : []);
  if (!c || facts.loading)
    return w.loading || w.authLoading || w.roleLoading || facts.loading ? (
      <p className="empty-small">Chargement du dossier…</p>
    ) : (
      <div className="empty-state"><FolderSearch size={38} /><h1>Dossier introuvable</h1><p>Il n’existe pas, ou il ne vous est pas attribué.</p></div>
    );
  const f = facts.of(id);
  if (!f)
    return <div className="empty-state"><h1>Dossier indisponible</h1><p>L’avancement n’a pas pu être chargé.</p><button className="button primary" onClick={facts.retry}>Réessayer</button></div>;
  return <Sheet c={c} f={f} search={search} />;
}

function Sheet({ c, f, search }: { c: Case; f: NonNullable<ReturnType<ReturnType<typeof useFacts>["of"]>>; search: CaseSearch }) {
  const w = useWorkshop();
  const name = useNames();
  const navigate = useNavigate();
  const [intent, setIntent] = useState<TabContext["intent"]>(null);
  const j = journey(c, w.data.tasks, f);
  const technician = !DEMO_BUILD && isTechnician(w.role);
  const supervisor = DEMO_BUILD || isSupervisor(w.role);
  const office = DEMO_BUILD || isOffice(w.role);
  const tabs = caseTabs.filter(([k]) => !technician || !["facturation", "livraison"].includes(k));
  const tab = tabs.find(([k]) => k === search.onglet)?.[0] ?? "synthese";
  const go = (onglet: CaseTab, fiche?: string) => void navigate({ to: "/dossiers/$id", params: { id: c.id }, search: { onglet: onglet === "synthese" ? undefined : onglet, fiche }, resetScroll: false });
  const mine = j.next && (DEMO_BUILD || canDo(j.next.need, w.role, w.user?.id, j.next.people));

  function start(next: NextAction) {
    if (next.key === "planifier-reception") return setIntent({ key: next.key, at: Date.now() });
    if (!DEMO_BUILD && (next.key === "etat-des-lieux" || next.key === "transmettre")) return void navigate({ to: "/reception", search: { case: c.id } });
    setIntent({ key: next.key, at: Date.now() });
    go(next.tab);
  }
  if (search.fiche && !DEMO_BUILD && supervisor)
    return <OpenedInspection key={search.fiche} id={search.fiche} close={() => { w.refresh(); go(tab); }} open={(fiche) => go(tab, fiche)} />;

  return (
    <div className="dos pil">
      <header className="dos-head">
        <div className="dos-title">
          <Plate value={c.plate} />
          <h1>{c.brand} {c.model}</h1>
          <StatusBadge status={j.status} />
          <PriorityBadge value={c.priority} />
        </div>
        <dl>
          <div><dt>Dossier</dt><dd>{c.number ? caseLabel(c.number) : "—"}</dd></div>
          <div><dt>Client</dt><dd><User size={14} /> {c.client_name}{c.phone && <a href={`tel:${c.phone.replace(/\s/g, "")}`} aria-label={`Appeler ${c.client_name}`}><Phone size={14} /> {c.phone}</a>}</dd></div>
          <div><dt>Responsable</dt><dd><UserCog size={14} /> {c.manager_id ? name(c.manager_id) : "À désigner"}</dd></div>
          <div><dt>Dossier créé le</dt><dd><Calendar size={14} /> {dateLabel(c.entry_date)}</dd></div>
          <div><dt>Véhicule reçu le</dt><dd><Calendar size={14} /> {c.received_at ? visitLabel(c.received_at) : isReceived(c) ? "Date non enregistrée" : "Pas encore réceptionné"}</dd></div>
          <div><dt>{c.returned_at ? "Rendu le" : "Livraison prévue"}</dt><dd><Calendar size={14} /> {c.returned_at ? dateLabel(c.returned_at.slice(0, 10)) : c.expected_return_date ? dateLabel(c.expected_return_date) : "À fixer"}</dd></div>
        </dl>
        <JourneyBar steps={j.steps} go={(t) => go(tabs.some(([k]) => k === t) ? t : "synthese")} />
        {j.blockers.length > 0 && (
          <div className="dos-note warn" role="status"><AlertTriangle size={20} /><div><b>{j.blockers.length > 1 ? `${j.blockers.length} blocages` : "Blocage"}</b>{j.blockers.map((b) => <p key={b}>{b}</p>)}</div></div>
        )}
        <section className="dos-next" aria-label="Prochaine action">
          {j.next ? (
            <>
              <div>
                <span>Prochaine action</span>
                <b>{j.next.label}</b>
                <p>{j.next.why}{j.next.why ? " · " : ""}{j.next.people.length ? j.next.people.map(name).join(", ") : needLabels[j.next.need]}</p>
              </div>
              {mine ? (
                <button type="button" className="button primary" onClick={() => start(j.next!)}>{j.next.label} <ArrowRight size={18} /></button>
              ) : (
                <p className="dos-who">À faire par : <b>{j.next.people.length ? j.next.people.map(name).join(", ") : needLabels[j.next.need]}</b>{w.role && !DEMO_BUILD ? <small>Votre rôle : {roleLabels[w.role]}</small> : null}</p>
              )}
            </>
          ) : (
            <div><span>Prochaine action</span><b>Aucune : dossier {c.closed_at && !c.returned_at ? "classé sans suite" : "terminé"}</b></div>
          )}
        </section>
      </header>
      <ReceptionGate key={intent?.key === "planifier-reception" ? intent.at : "gate"} c={c} f={f} next={j.next} planning={intent?.key === "planifier-reception"} quote={() => j.next && start(j.next)} />
      <div className="detail-tabs dos-tabs" role="tablist" aria-label="Rubriques du dossier">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => go(k)}>{label}</button>
        ))}
      </div>
      <div className="dos-body" role="tabpanel" aria-label={tabs.find(([k]) => k === tab)![1]}>
        <CaseTabContent key={`${tab}-${intent?.at ?? 0}`} tab={tab} ctx={{ c, f, j, go, supervisor, office, technician, intent, clear: () => setIntent(null) }} />
      </div>
    </div>
  );
}
