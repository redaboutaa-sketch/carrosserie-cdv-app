import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, CalendarDays, Car, CheckCheck, ChevronDown, FileText, KeyRound, Plus, Wallet, Wrench } from "lucide-react";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isOffice } from "@/lib/roles";
import { caseStatus, CONTROL, READY, type Case } from "@/lib/workshop";
import { canDo, journey, needLabels, type NextAction } from "@/lib/journey";
import { casePriority } from "@/lib/pilotage";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate, PriorityBadge } from "@/components/workshop-shared";
import { useFacts } from "@/components/dossier/use-facts";
import { useNames } from "@/components/pilotage/people";

type Row = { c: Case; next: NextAction };
const LIMIT = 8;

/** Accueil : ce que la personne connectée peut faire maintenant, puis ce qui dépend des autres. */
export function HomePage() {
  const w = useWorkshop();
  const open = w.data.cases.filter((c) => !c.returned_at || (!DEMO_BUILD && !c.closed_at));
  const facts = useFacts(open);
  const rows = open.sort(casePriority).flatMap((c): Row[] => {
    const f = facts.of(c.id);
    const next = f && journey(c, w.data.tasks, f).next;
    return next ? [{ c, next }] : [];
  });
  const mine = rows.filter((r) => DEMO_BUILD || canDo(r.next.need, w.role, w.user?.id, r.next.people));
  const others = rows.filter((r) => !mine.includes(r));
  const inside = open.filter((c) => !c.returned_at);
  const status = new Map(inside.map((c) => [c.id, caseStatus(c, w.data.tasks)]));
  const count = (test: (s: string) => boolean) => [...status.values()].filter(test).length;
  const office = DEMO_BUILD || isOffice(w.role), billing = DEMO_BUILD || isBilling(w.role);
  const tiles = [
    { label: "Réceptions à terminer", value: inside.filter((c) => !c.sent_to_workshop_at && !DEMO_BUILD).length, icon: KeyRound, style: "blue", to: "/reception" as const, search: {} },
    { label: "Devis à préparer ou valider", value: count((s) => s === "Devis à valider"), icon: FileText, style: "blue", to: "/dossiers" as const, search: { status: "Devis à valider" } },
    { label: "Interventions bloquées", value: w.data.tasks.filter((t) => status.has(t.case_id) && ["Bloquée", "En attente de pièces"].includes(t.status)).length, icon: AlertTriangle, style: "amber", to: "/atelier" as const, search: { vue: "vehicules", focus: "arret" } },
    { label: "Contrôles à faire", value: count((s) => s === CONTROL), icon: Wrench, style: "amber", to: "/livraison" as const, search: {} },
    { label: "Prêts à restituer", value: count((s) => s === READY), icon: CheckCheck, style: "green", to: "/livraison" as const, search: {} },
    ...(billing ? [{ label: "Rendus, à clôturer", value: open.length - inside.length, icon: Wallet, style: "blue", to: "/livraison" as const, search: {} }] : []),
  ];
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow"><CalendarDays size={13} /> {new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }).toUpperCase()}</div>
          <h1>Accueil</h1>
          <p>{inside.length} véhicule{inside.length > 1 ? "s" : ""} en cours. Commencez par ce qui vous attend.</p>
        </div>
        <Link className="button primary" to="/reception"><Plus size={18} /> Réceptionner un véhicule</Link>
      </div>
      <div className="stats-grid home-tiles">
        {tiles.map((t) => (
          <Link key={t.label} to={t.to} search={t.search} className={`stat-card ${t.style}`}>
            <div className="stat-top"><span>{t.label}</span><span className="stat-icon"><t.icon size={18} /></span></div>
            <div className="stat-value">{t.value}</div>
          </Link>
        ))}
      </div>
      {facts.error ? (
        <div className="empty-state"><p>Les prochaines actions n’ont pas pu être chargées.</p><button className="button secondary" onClick={facts.retry}>Réessayer</button></div>
      ) : (
        <>
          <Todo title="À faire par vous" rows={mine} empty={facts.loading ? "Chargement…" : "Rien ne vous attend pour le moment."} />
          {others.length > 0 && <Todo title="En attente d’une autre personne" rows={others} quiet />}
        </>
      )}
      {office && <p><Link className="text-button" to="/dossiers"><Car size={14} /> Tous les dossiers véhicules <ArrowRight size={14} /></Link></p>}
    </WorkshopShell>
  );
}

function Todo({ title, rows, quiet, empty }: { title: string; rows: Row[]; quiet?: boolean; empty?: string }) {
  const name = useNames();
  const navigate = useNavigate();
  const [all, setAll] = useState(false);
  const list = (
    <ul className="home-list">
      {rows.slice(0, all ? undefined : LIMIT).map(({ c, next }) => (
        <li key={c.id}>
          <button type="button" aria-label={`${next.label}, dossier ${c.plate}`} onClick={() => void navigate({ to: "/dossiers/$id", params: { id: c.id }, search: quiet || next.tab === "synthese" ? {} : { onglet: next.tab } })}>
            <Plate value={c.plate} />
            <span><b>{next.label}</b><small>{c.brand} {c.model} · {c.client_name}{next.why ? ` · ${next.why}` : ""}</small></span>
            <PriorityBadge value={c.priority} />
            {quiet && <em>{next.people.length ? next.people.map(name).join(", ") : needLabels[next.need]}</em>}
            <ArrowRight size={17} />
          </button>
        </li>
      ))}
    </ul>
  );
  const more = rows.length > LIMIT && !all && <button type="button" className="text-button" onClick={() => setAll(true)}>Afficher les {rows.length} dossiers</button>;
  if (quiet) return <details className="section-card home-todo"><summary><b>{title}</b> <span className="count-chip">{rows.length}</span><ChevronDown size={18} /></summary>{list}{more}</details>;
  return <section className="section-card home-todo"><h2>{title} <span className="count-chip">{rows.length}</span></h2>{rows.length ? list : <div className="empty-small">{empty}</div>}{more}</section>;
}
