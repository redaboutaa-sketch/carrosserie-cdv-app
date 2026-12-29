import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, CalendarClock, CalendarDays, Car, CheckCheck, ChevronDown, FileText, Hourglass, KeyRound, Package, Plus, ShieldCheck, UserPlus, Wallet, Wrench } from "lucide-react";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isOffice } from "@/lib/roles";
import { AT_WORKSHOP, caseStatus, CONTROL, isPresent, READY, type Case } from "@/lib/workshop";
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
  const open = w.data.cases.filter((c) => !c.closed_at && (!c.returned_at || !DEMO_BUILD));
  const facts = useFacts(open);
  const rows = open.sort(casePriority).flatMap((c): Row[] => {
    const f = facts.of(c.id);
    const next = f && journey(c, w.data.tasks, f).next;
    return next ? [{ c, next }] : [];
  });
  const mine = rows.filter((r) => DEMO_BUILD || canDo(r.next.need, w.role, w.user?.id, r.next.people));
  const others = rows.filter((r) => !mine.includes(r));
  const running = open.filter((c) => !c.returned_at);
  const inside = running.filter(isPresent);
  const status = running.map((c) => caseStatus(c, w.data.tasks));
  const office = DEMO_BUILD || isOffice(w.role), billing = DEMO_BUILD || isBilling(w.role);
  const cases = (label: string, icon: typeof Car, style: string, ...names: string[]) => ({ label, icon, style, value: status.filter((s) => names.includes(s)).length, to: "/dossiers" as const, search: { status: names[0]! } });
  const pipeline = [
    cases("Devis à préparer", FileText, "blue", "Devis à préparer"),
    cases("Devis en préparation", FileText, "blue", "Devis en préparation"),
    cases("En attente d’acceptation", Hourglass, "amber", "En attente d’acceptation"),
    cases("Devis refusés ou expirés", AlertTriangle, "amber", "Devis refusé", "Devis expiré"),
    cases("Réceptions à planifier", CalendarClock, "green", "Réception à planifier"),
    cases("Réceptions planifiées", KeyRound, "green", "Réception planifiée"),
  ].map((t) => (t.label === "Devis refusés ou expirés" && !status.includes("Devis refusé") ? { ...t, search: { status: "Devis expiré" } } : t));
  const activity = [
    { label: "Véhicules à l’atelier", value: inside.length, icon: Car, style: "blue", to: "/dossiers" as const, search: { status: AT_WORKSHOP } },
    cases("En attente d’affectation", UserPlus, "amber", "En attente d’affectation"),
    cases("En réparation", Wrench, "blue", "En réparation"),
    cases("En attente de pièces", Package, "amber", "En attente de pièces"),
    { ...cases("Contrôles à faire", ShieldCheck, "amber", CONTROL), to: "/livraison" as const, search: {} },
    { ...cases("Prêts à restituer", CheckCheck, "green", READY), to: "/livraison" as const, search: {} },
    ...(billing ? [{ label: "Rendus, à clôturer", value: open.length - running.length, icon: Wallet, style: "blue", to: "/livraison" as const, search: {} }] : []),
  ];
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow"><CalendarDays size={13} /> {new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }).toUpperCase()}</div>
          <h1>Accueil</h1>
          <p>{inside.length} véhicule{inside.length > 1 ? "s" : ""} à l’atelier, {running.length - inside.length} dossier{running.length - inside.length > 1 ? "s" : ""} avant réception. Commencez par ce qui vous attend.</p>
        </div>
        <Link className="button primary" to="/dossiers/nouveau"><Plus size={18} /> Nouveau dossier</Link>
      </div>
      {([["Avant la réception", pipeline], ["Activité de l’atelier", activity]] as const).map(([title, tiles]) => (
        <section key={title} aria-label={title} className="home-group">
          <h2>{title}</h2>
          <div className="stats-grid home-tiles">
            {tiles.map((t) => (
              <Link key={t.label} to={t.to} search={t.search} className={`stat-card ${t.style}`}>
                <div className="stat-top"><span>{t.label}</span><span className="stat-icon"><t.icon size={18} /></span></div>
                <div className="stat-value">{t.value}</div>
              </Link>
            ))}
          </div>
        </section>
      ))}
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
