import { assignablePeople } from "@/lib/workshop";
import { isSupervisor, isTechnician } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Plus, Search, Car, Wrench, Package, CheckCheck, ArrowUpRight, ChevronDown,
  ChevronLeft, ChevronRight, SlidersHorizontal, Clock, ArrowRight, FlaskConical,
  CalendarDays, X, ShieldCheck,
} from "lucide-react";
import { z } from "zod";
import { useState } from "react";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate, StatusBadge, Progress, Category, dateLabel } from "@/components/workshop-shared";
import { caseStatus, caseStatuses, CONTROL, READY, type Case, type Task } from "@/lib/workshop";
import { searchWorkshopCases } from "@/lib/cases.functions";
import { CaseQuickEdit } from "@/components/pilotage/board";
import { CaseTeam } from "@/components/pilotage/assign";
import { TechnicianWorkspace } from "@/components/technician-workspace";

const PAGE_SIZE = 8;
type SearchRow = Case & { tasks: Task[]; computed_status: string };
type SearchResult = {
  rows: SearchRow[];
  total: number;
  counts: { active: number; repair: number; waiting: number; control?: number; ready: number };
};
export const Route = createFileRoute("/")({
  validateSearch: z.object({
    q: z.string().optional(), status: z.string().optional(), category: z.string().optional(),
    technician: z.string().optional(), date: z.string().optional(), page: z.number().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Tableau de bord · Carrosserie de Vendeville" },
      { name: "description", content: "Suivi des véhicules, interventions et restitutions de votre atelier." },
      { property: "og:title", content: "Votre atelier · Carrosserie de Vendeville" },
      { property: "og:description", content: "Tous les véhicules et les interventions, en un coup d’œil." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DashboardEntry,
});

function DashboardEntry() {
  const w = useWorkshop();
  return !DEMO_BUILD && isTechnician(w.role) ? <TechnicianWorkspace /> : <Dashboard />;
}

function Dashboard() {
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
      && (!search.status || status === search.status)
      && (!search.category || tasks.some((t) => t.category === search.category))
      && (!search.technician || tasks.some((t) => t.assignee_id === search.technician))
      && (!search.date || c.entry_date === search.date);
  });
  const demoActive = w.data.cases.filter((c) => !c.returned_at);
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
  const stats = [
    { label: "Véhicules à l’atelier", value: counts.active, icon: Car, style: "mint", note: "Dossiers en cours", filter: "" },
    { label: "En réparation", value: counts.repair, icon: Wrench, style: "blue", note: "L’atelier est en action", filter: "En réparation" },
    { label: "En attente de pièces", value: counts.waiting, icon: Package, style: "amber", note: "Interventions à débloquer", filter: "En attente de pièces" },
    { label: "Contrôle qualité à faire", value: counts.control ?? 0, icon: ShieldCheck, style: "amber", note: "Avant de prévenir le client", filter: CONTROL },
    { label: "Prêts à restituer", value: counts.ready, icon: CheckCheck, style: "green", note: "Clients à accueillir", filter: "Prêt à restituer" },
  ];
  const tabs = [
    { label: "Tous les véhicules", filter: "", count: DEMO_BUILD ? w.data.cases.length : total },
    { label: "En réparation", filter: "En réparation", count: counts.repair },
    { label: "En attente de pièces", filter: "En attente de pièces", count: counts.waiting },
    { label: "Contrôle qualité", filter: CONTROL, count: counts.control ?? 0 },
    { label: "Prêts à restituer", filter: "Prêt à restituer", count: counts.ready },
  ];

  return (
    <WorkshopShell>
      <div className="page-heading">
        <div><div className="eyebrow"><span className="live-dot" /> LE POINT SUR VOTRE ATELIER</div><h1>Tableau de bord</h1><p>Chaque véhicule, chaque étape. Gardez le contrôle de votre atelier.</p></div>
        <button className="button primary" onClick={() => w.setNewOpen(true)} disabled={!DEMO_BUILD && !isSupervisor(w.role)}><Plus size={18} /> Enregistrer un véhicule</button>
      </div>
      <div className="date-line"><CalendarDays size={14} /><span>{new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span><span className="date-rule" /></div>
      <div className="stats-grid five">{stats.map((stat) => <button key={stat.label} className={`stat-card ${stat.style}`} onClick={() => change({ status: stat.filter })}><div className="stat-top"><span>{stat.label}</span><span className="stat-icon"><stat.icon size={18} /></span></div><div className="stat-value">{String(stat.value).padStart(2, "0")}<ArrowUpRight size={17} /></div><div className="stat-note"><span className="stat-dot" />{stat.note}</div></button>)}</div>
      <div className="vehicles-panel">
        <div className="panel-title-row"><div><h2>Suivi des véhicules <span className="count-chip">{total}</span></h2><p>Recherche et filtres appliqués à tous les dossiers accessibles.</p></div><span className="panel-live"><span className="live-dot" /> {DEMO_BUILD ? "Vue de démonstration" : "Dossiers de l’atelier"}</span></div>
        <div className="table-toolbar">
          <label className="search-box"><Search size={17} /><ClientOnly fallback={<span className="search-placeholder">Rechercher une plaque, un modèle, un client…</span>}><input aria-label="Rechercher un véhicule" placeholder="Rechercher une plaque, un modèle, un client…" value={search.q ?? ""} onChange={(e) => change({ q: e.target.value })} /></ClientOnly>{search.q ? <button aria-label="Effacer la recherche" onClick={() => change({ q: "" })}><X size={14} /></button> : <span>⌘ K</span>}</label>
          <div className="filter-controls"><label className="filter-select"><select aria-label="Filtrer par catégorie" value={search.category ?? ""} onChange={(e) => change({ category: e.target.value })}><option value="">Toutes les catégories</option>{w.data.categories.map((c) => <option key={c}>{c}</option>)}</select><ChevronDown size={14} /></label><button className={`button secondary filter-button ${filters ? "is-active" : ""}`} onClick={() => setFilters(!filters)}><SlidersHorizontal size={15} /> Filtres{(search.technician || search.date) && <span className="filter-dot" />}</button></div>
        </div>
        {filters && <div className="expanded-filters"><label className="form-field"><span>Technicien</span><select aria-label="Filtrer par technicien" value={search.technician ?? ""} onChange={(e) => change({ technician: e.target.value })}><option value="">Tous les techniciens</option>{assignablePeople(w.data.people).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label><label className="form-field"><span>Date d’entrée</span><input aria-label="Filtrer par date d’entrée" type="date" value={search.date ?? ""} onChange={(e) => change({ date: e.target.value })} /></label><label className="form-field"><span>Statut</span><select aria-label="Filtrer par statut" value={search.status ?? ""} onChange={(e) => change({ status: e.target.value })}><option value="">Tous les statuts</option>{caseStatuses.map((s) => <option key={s}>{s}</option>)}</select></label><button className="text-button" onClick={() => change({ status: "", category: "", technician: "", date: "", q: "" })}>Réinitialiser</button></div>}
        <div className="vehicle-tabs">{tabs.map((tab) => <button key={tab.label} className={(search.status ?? "") === tab.filter ? "active" : ""} onClick={() => change({ status: tab.filter })}>{tab.label}<span>{tab.count}</span></button>)}</div>
        {liveSearch.isError && !DEMO_BUILD ? <div className="empty-state"><p>La recherche n’a pas pu être chargée.</p><button className="button secondary" onClick={() => liveSearch.refetch()}>Réessayer</button></div> : (
          <div className="table-scroll"><table className="vehicle-table"><thead><tr><th>VÉHICULE</th><th>CLIENT</th><th>INTERVENTIONS</th><th>AVANCEMENT</th><th>STATUT</th><th>AFFECTATION ET PRIORITÉ</th><th>ENTRÉE <ChevronDown size={11} /></th><th /></tr></thead><tbody>{rows.map(({ c, tasks, status }) => { const cats = [...new Set(tasks.map((t) => t.category))]; return <tr key={c.id} className={status === "En attente de pièces" ? "row-warning" : status === "Prêt à restituer" ? "row-ready" : ""} onClick={() => w.openCase(c.id)}><td><button className="vehicle-link" onClick={(e) => { e.stopPropagation(); w.openCase(c.id); }} aria-label={`Ouvrir le dossier ${c.plate}`}><Plate value={c.plate} /><span>{c.brand} <b>{c.model}</b></span></button></td><td><span className="client-name">{c.client_name}</span><span className="table-subtext">{c.phone || "Numéro manquant"}</span></td><td><div className="category-list">{cats.length ? cats.map((cat) => <Category key={cat} name={cat} />) : <span className="table-subtext">Devis à valider</span>}</div></td><td><Progress vehicle={c} tasks={tasks} /></td><td><StatusBadge status={status} />{status === "En attente de pièces" && <span className="block-note"><Clock size={11} /> {tasks.find((t) => t.status === "En attente de pièces")?.part || "Pièce attendue"}</span>}</td><td><CaseQuickEdit c={c} /><CaseTeam c={c} /></td><td><span className="entry-date">{dateLabel(c.entry_date)}</span></td><td><ChevronRight size={17} className="row-arrow" /></td></tr>; })}</tbody></table>{rows.length === 0 && <div className="empty-small">{liveSearch.isLoading && !DEMO_BUILD ? "Chargement des dossiers…" : "Aucun véhicule ne correspond à votre recherche."}</div>}</div>
        )}
        <div className="table-footer"><span>{total > 0 ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} sur ${total} véhicules` : "0 véhicule"}</span><div><button className="pagination-button" aria-label="Page précédente" disabled={page === 1} onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, page: page - 1 }) })}><ChevronLeft size={15} /></button><span className="current-page">{page}</span><button className="pagination-button" aria-label="Page suivante" disabled={page * PAGE_SIZE >= total} onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, page: page + 1 }) })}><ChevronRight size={15} /></button></div></div>
      </div>
      <div className="bottom-grid"><section className="activity-panel"><div className="section-heading"><h2>Dernières activités</h2><Link to="/notifications">Tout voir <ArrowRight size={13} /></Link></div>{w.data.notifications.slice(0, 3).map((n, i) => <button className="activity-row" key={n.id} onClick={() => w.openCase(n.case_id)}><span className={`activity-icon ${n.title.includes("pièces") || n.title.includes("plaquettes") ? "amber" : "green"}`}>{n.title.includes("pièces") || n.title.includes("plaquettes") ? <Package size={16} /> : <CheckCheck size={16} />}</span><div><b>{n.title}</b><span>{w.data.cases.find((c) => c.id === n.case_id)?.plate} · {DEMO_BUILD ? "Aujourd’hui" : new Date(n.created_at).toLocaleDateString("fr-FR")}</span></div><span className="activity-time">{DEMO_BUILD ? ["08:45", "08:20", "08:05"][i] : new Date(n.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span></button>)}{!w.data.notifications.length && <div className="empty-small">Les prochaines activités de votre atelier apparaîtront ici.</div>}</section><section className="test-info-panel"><div className="test-info-icon"><FlaskConical size={22} /></div><span className="test-info-tag">TRANQUILLITÉ D’ESPRIT</span><h2>Le bon message.<br />Au bon moment.</h2><p>Le client est prévenu une seule fois par e-mail, après un contrôle qualité conforme.</p><div><span className="live-dot" /> SMS simulés <span>Aucun SMS réel envoyé</span></div></section></div>
    </WorkshopShell>
  );
}
