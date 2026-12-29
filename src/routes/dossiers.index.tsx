import { assignablePeople } from "@/lib/workshop";
import { isSupervisor } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronLeft, ChevronRight, Clock, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { z } from "zod";
import { useState } from "react";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate, StatusBadge, Progress, Category, dateLabel } from "@/components/workshop-shared";
import { AT_WORKSHOP, caseStatus, caseStatuses, CONTROL, isPresent, READY, type Case, type Task } from "@/lib/workshop";
import { searchWorkshopCases } from "@/lib/cases.functions";
import { CaseQuickEdit } from "@/components/pilotage/board";
import { CaseTeam } from "@/components/pilotage/assign";
import { useFacts } from "@/components/dossier/use-facts";
import { journey, needLabels, type Facts } from "@/lib/journey";
import { useNames } from "@/components/pilotage/people";

const PAGE_SIZE = 8;
type SearchRow = Case & { tasks: Task[]; computed_status: string };
type SearchResult = {
  rows: SearchRow[];
  total: number;
  counts: { active: number; repair: number; waiting: number; control?: number; ready: number };
};
export const Route = createFileRoute("/dossiers/")({
  validateSearch: z.object({
    q: z.string().optional(), status: z.string().optional().transform((s) => (s === "Devis à valider" ? "En attente d’acceptation" : s)), category: z.string().optional(),
    technician: z.string().optional(), date: z.string().optional(), page: z.number().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Dossiers véhicules · Carrosserie de Vendeville" },
      { name: "description", content: "Suivi des véhicules, interventions et restitutions de votre atelier." },
      { property: "og:title", content: "Dossiers véhicules · Carrosserie de Vendeville" },
      { property: "og:description", content: "Tous les véhicules et les interventions, en un coup d’œil." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CaseList,
});

function CaseList() {
  const w = useWorkshop();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const runSearch = useServerFn(searchWorkshopCases);
  const [filters, setFilters] = useState(false);
  const page = Math.max(1, search.page ?? 1);
  const change = (values: Partial<typeof search>) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, ...values, page: 1 }) });
  const liveSearch = useQuery({
    queryKey: ["case-search", w.user?.id, search.q, search.status, search.category, search.technician, search.date, page],
    enabled: !DEMO_BUILD && !!w.role,
    queryFn: async () =>
      (await runSearch({
        data: {
          query: search.q ?? "", status: search.status ?? "", category: search.category ?? "",
          technician: search.technician ?? "", date: search.date ?? "", page, pageSize: PAGE_SIZE,
        },
      })) as unknown as SearchResult,
  });

  const normalized = (search.q ?? "").toLowerCase().replace(/[^a-zà-ÿ0-9]/gi, "");
  const demoFiltered = w.data.cases.filter((c) => {
    const status = caseStatus(c, w.data.tasks);
    const tasks = w.data.tasks.filter((t) => t.case_id === c.id);
    return `${c.plate} ${c.brand} ${c.model} ${c.client_name}`.toLowerCase().replace(/[^a-zà-ÿ0-9]/gi, "").includes(normalized)
      && (!search.status || status === search.status || (search.status === AT_WORKSHOP && isPresent(c)))
      && (!search.category || tasks.some((t) => t.category === search.category))
      && (!search.technician || tasks.some((t) => t.assignee_id === search.technician))
      && (!search.date || c.entry_date === search.date);
  });
  const demoActive = w.data.cases.filter(isPresent);
  const demoCount = (status: string) => demoActive.filter((c) => caseStatus(c, w.data.tasks) === status).length;
  const demoRows = demoFiltered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((c) => ({
    c, tasks: w.data.tasks.filter((t) => t.case_id === c.id), status: caseStatus(c, w.data.tasks),
  }));
  const rows: { c: Case; tasks: Task[]; status: string }[] = DEMO_BUILD
    ? demoRows
    : (liveSearch.data?.rows ?? []).map((row) => ({ c: row, tasks: row.tasks, status: row.computed_status }));
  const total = DEMO_BUILD ? demoFiltered.length : (liveSearch.data?.total ?? 0);
  const counts = DEMO_BUILD
    ? { active: demoActive.length, repair: demoCount("En réparation"), waiting: demoCount("En attente de pièces"), control: demoCount(CONTROL), ready: demoCount(READY) }
    : (liveSearch.data?.counts ?? { active: 0, repair: 0, waiting: 0, control: 0, ready: 0 });
  const facts = useFacts(rows.map((r) => r.c));
  const tabs = [
    { label: "Tous les véhicules", filter: "", count: DEMO_BUILD ? w.data.cases.length : total },
    { label: "À l’atelier", filter: AT_WORKSHOP, count: counts.active },
    { label: "En attente d’acceptation", filter: "En attente d’acceptation", count: undefined },
    { label: "Réceptions à planifier", filter: "Réception à planifier", count: undefined },
    { label: "En réparation", filter: "En réparation", count: counts.repair },
    { label: "En attente de pièces", filter: "En attente de pièces", count: counts.waiting },
    { label: "Contrôle qualité", filter: CONTROL, count: counts.control ?? 0 },
    { label: "Prêts à restituer", filter: "Prêt à restituer", count: counts.ready },
    { label: "Restitués", filter: "Restitué", count: undefined },
  ];

  return (
    <WorkshopShell>
      <div className="page-heading">
        <div><div className="eyebrow">DU DEVIS À LA LIVRAISON</div><h1>Dossiers véhicules</h1><p>Retrouvez un véhicule et ouvrez son dossier complet.</p></div>
        {(DEMO_BUILD || isSupervisor(w.role)) && <Link className="button primary" to="/dossiers/nouveau"><Plus size={18} /> Nouveau dossier</Link>}
      </div>
      <div className="vehicles-panel">
        <div className="panel-title-row"><div><h2>Tous les dossiers <span className="count-chip">{total}</span></h2><p>Recherche et filtres appliqués à tous les dossiers accessibles.</p></div><span className="panel-live"><span className="live-dot" /> {DEMO_BUILD ? "Vue de démonstration" : "Dossiers de l’atelier"}</span></div>
        <div className="table-toolbar">
          <label className="search-box"><Search size={17} /><ClientOnly fallback={<span className="search-placeholder">Rechercher une plaque, un modèle, un client…</span>}><input aria-label="Rechercher un véhicule" placeholder="Rechercher une plaque, un modèle, un client…" value={search.q ?? ""} onChange={(e) => change({ q: e.target.value })} /></ClientOnly>{search.q ? <button aria-label="Effacer la recherche" onClick={() => change({ q: "" })}><X size={14} /></button> : <span>⌘ K</span>}</label>
          <div className="filter-controls"><label className="filter-select"><select aria-label="Filtrer par catégorie" value={search.category ?? ""} onChange={(e) => change({ category: e.target.value })}><option value="">Toutes les catégories</option>{w.data.categories.map((c) => <option key={c}>{c}</option>)}</select><ChevronDown size={14} /></label><button className={`button secondary filter-button ${filters ? "is-active" : ""}`} onClick={() => setFilters(!filters)}><SlidersHorizontal size={15} /> Filtres{(search.technician || search.date) && <span className="filter-dot" />}</button></div>
        </div>
        {filters && <div className="expanded-filters"><label className="form-field"><span>Technicien</span><select aria-label="Filtrer par technicien" value={search.technician ?? ""} onChange={(e) => change({ technician: e.target.value })}><option value="">Tous les techniciens</option>{assignablePeople(w.data.people).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label><label className="form-field"><span>Date de création</span><input aria-label="Filtrer par date de création" type="date" value={search.date ?? ""} onChange={(e) => change({ date: e.target.value })} /></label><label className="form-field"><span>Statut</span><select aria-label="Filtrer par statut" value={search.status ?? ""} onChange={(e) => change({ status: e.target.value })}><option value="">Tous les statuts</option><option>{AT_WORKSHOP}</option>{caseStatuses.map((s) => <option key={s}>{s}</option>)}</select></label><button className="text-button" onClick={() => change({ status: "", category: "", technician: "", date: "", q: "" })}>Réinitialiser</button></div>}
        <div className="vehicle-tabs">{tabs.map((tab) => <button key={tab.label} className={(search.status ?? "") === tab.filter ? "active" : ""} onClick={() => change({ status: tab.filter })}>{tab.label}{tab.count !== undefined && <span>{tab.count}</span>}</button>)}</div>
        {liveSearch.isError && !DEMO_BUILD ? <div className="empty-state"><p>La recherche n’a pas pu être chargée.</p><button className="button secondary" onClick={() => liveSearch.refetch()}>Réessayer</button></div> : (
          <div className="table-scroll"><table className="vehicle-table dos-list"><thead><tr><th>VÉHICULE</th><th>CLIENT</th><th>INTERVENTIONS</th><th>AVANCEMENT</th><th>STATUT</th><th>AFFECTATION ET PRIORITÉ</th><th>CRÉÉ LE <ChevronDown size={11} /></th><th /></tr></thead><tbody>{rows.map(({ c, tasks, status }) => { const cats = [...new Set(tasks.map((t) => t.category))]; return <tr key={c.id} className={status === "En attente de pièces" ? "row-warning" : status === "Prêt à restituer" ? "row-ready" : ""} onClick={() => w.openCase(c.id)}><td><button className="vehicle-link" onClick={(e) => { e.stopPropagation(); w.openCase(c.id); }} aria-label={`Ouvrir le dossier ${c.plate}`}><Plate value={c.plate} /><span>{c.brand} <b>{c.model}</b></span></button></td><td><span className="client-name">{c.client_name}</span><span className="table-subtext">{c.phone || "Numéro manquant"}</span></td><td><div className="category-list">{cats.length ? cats.map((cat) => <Category key={cat} name={cat} />) : <span className="table-subtext">Aucune intervention</span>}</div></td><td><Progress vehicle={c} tasks={tasks} /><NextStep c={c} f={facts.of(c.id)} /></td><td><StatusBadge status={status} />{c.quote_reference && <span className="table-subtext">Devis {c.quote_reference}</span>}{!isPresent(c) && !c.returned_at && !c.closed_at && <span className="table-subtext">{c.reception_confirmed_at && c.reception_at ? `Réception le ${dateLabel(c.reception_at.slice(0, 10))}` : "Véhicule non réceptionné"}</span>}{status === "En attente de pièces" && <span className="block-note"><Clock size={11} /> {tasks.find((t) => t.status === "En attente de pièces")?.part || "Pièce attendue"}</span>}</td><td><CaseQuickEdit c={c} /><CaseTeam c={c} /></td><td><span className="entry-date">{dateLabel(c.entry_date)}</span></td><td><ChevronRight size={17} className="row-arrow" /></td></tr>; })}</tbody></table>{rows.length === 0 && <div className="empty-small">{liveSearch.isLoading && !DEMO_BUILD ? "Chargement des dossiers…" : "Aucun véhicule ne correspond à votre recherche."}</div>}</div>
        )}
        <div className="table-footer"><span>{total > 0 ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} sur ${total} véhicules` : "0 véhicule"}</span><div><button className="pagination-button" aria-label="Page précédente" disabled={page === 1} onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, page: page - 1 }) })}><ChevronLeft size={15} /></button><span className="current-page">{page}</span><button className="pagination-button" aria-label="Page suivante" disabled={page * PAGE_SIZE >= total} onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, page: page + 1 }) })}><ChevronRight size={15} /></button></div></div>
      </div>
    </WorkshopShell>
  );
}

/** Prochaine action du dossier et personne attendue, comme sur la fiche. */
function NextStep({ c, f }: { c: Case; f: Facts | undefined }) {
  const w = useWorkshop();
  const name = useNames();
  const next = f && journey(c, w.data.tasks, f).next;
  if (!next) return null;
  return <span className="dos-row-next"><b>{next.label}</b><small>{next.people.length ? next.people.map(name).join(", ") : needLabels[next.need]}</small></span>;
}
