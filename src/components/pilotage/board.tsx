import { useState, type DragEvent, type ReactNode } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { AlertTriangle, CalendarDays, Check, CheckCheck, Clock, ShieldCheck, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { Category, Plate, PriorityBadge, Progress, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead, isSupervisor } from "@/lib/roles";
import { assignablePeople, caseStatus, CONTROL, priorities, priorityLabels, type Case, type Priority, type Task } from "@/lib/workshop";
import { dayKey, durationLabel, elapsedSeconds, isLate, isRunning, nextWorkingDay, occupancy, weekDays, workersOf } from "@/lib/planning";
import { blockText, boardCounts, byPriority, casePriority, drift, isOpen, needsAssignee, taskState, taskStates, workload, type Focus, type TaskState } from "@/lib/pilotage";
import { CaseTeam, TaskProgress } from "./assign";
import { QuickAssign, initials, useNames } from "./people";
import { CommandDialog, useNow } from "./task-actions";
import { usePilotage } from "./use-pilotage";

const route = getRouteApi("/interventions");
const views = { statut: "Par statut", equipe: "Par collaborateur", vehicules: "Par véhicule", liste: "Liste", temps: "Temps estimé et réel" } as const;
type View = keyof typeof views;
const allowDrop = (e: DragEvent<HTMLElement>) => e.preventDefault();

export function WorkshopBoard() {
  return (
    <WorkshopShell>
      <Board />
    </WorkshopShell>
  );
}

function Board() {
  const w = useWorkshop();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const now = useNow(w.data.tasks.some(isRunning) && search.view === "temps");
  const name = useNames();
  const { act, assign } = usePilotage();
  const [dialog, setDialog] = useState<{ task: Task; command: "block" | "reopen" } | null>(null);
  if (now === null) return <div className="empty-small">Chargement de l’atelier…</div>;

  const lead = DEMO_BUILD || isLead(w.role);
  const view: View = search.view && search.view in views ? (search.view as View) : "statut";
  const go = (values: Partial<typeof search>) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...values }) });
  const cases = new Map(w.data.cases.filter((c) => !c.returned_at).map((c) => [c.id, c]));
  const { tasks: all, focus, control, ready } = boardCounts(w.data, now);
  const vehicleFocus = search.focus === "prets" ? ready : search.focus === "controle" ? control : null;
  const focused = search.focus && search.focus in focus ? (search.focus as Focus) : null;
  const tasks = (focused ? focus[focused] : all)
    .filter((t) => (!search.technician || workersOf(t).includes(search.technician)) && (!search.category || t.category === search.category))
    .sort(byPriority);

  const tiles: { key: Focus | "controle" | "prets"; label: string; value: number; icon: typeof Clock; style: string }[] = [
    { key: "a-affecter", label: "À affecter", value: focus["a-affecter"].length, icon: UserPlus, style: "blue" },
    { key: "retard", label: "En retard", value: focus.retard.length, icon: Clock, style: "amber" },
    { key: "bloquees", label: "Bloquées", value: focus.bloquees.length, icon: AlertTriangle, style: "amber" },
    { key: "a-valider", label: "Terminées à valider", value: focus["a-valider"].length, icon: Check, style: "blue" },
    { key: "controle", label: "Contrôles qualité à faire", value: control.length, icon: ShieldCheck, style: "amber" },
    { key: "prets", label: "Prêts à restituer", value: ready.length, icon: CheckCheck, style: "green" },
  ];

  /** Passe une carte d’une colonne à l’autre, à la souris ou par la liste « Déplacer vers ». */
  function move(task: Task, to: TaskState) {
    const from = taskState(task);
    if (from === to) return;
    const open = isOpen(task);
    if (to === "À affecter" && open && !isRunning(task)) return void assign(task, "");
    if (to === "À faire" && !open) return setDialog({ task, command: "reopen" });
    if (to === "À faire" && from === "À affecter") return w.openTask(task.id);
    if (to === "En cours" && open) return task.assignee_id ? void act(task, "start") : w.openTask(task.id);
    if (to === "En pause" && from === "En cours") return void act(task, "pause");
    if (to === "Bloquée" && open) return setDialog({ task, command: "block" });
    if (to === "Validée" && from === "Terminée") return void act(task, "validate");
    if (to === "Terminée" && open) {
      const last = !w.data.tasks.some((t) => t.case_id === task.case_id && t.id !== task.id && isOpen(t));
      const text = last
        ? "C’est la dernière intervention : le véhicule passera en attente de contrôle qualité. Terminer ?"
        : "Marquer cette intervention comme terminée ?";
      if (window.confirm(text)) void act(task, "finish");
      return;
    }
    toast.info(`Une intervention « ${from} » ne passe pas directement à « ${to} ».`);
  }
  const drag = (task: Task) =>
    lead ? { draggable: true, onDragStart: (e: DragEvent<HTMLElement>) => { e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; } } : {};
  const dropped = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    return w.data.tasks.find((t) => t.id === e.dataTransfer.getData("text/plain"));
  };

  const card = (t: Task, extra?: ReactNode) => {
    const c = cases.get(t.case_id);
    if (!c) return null;
    const late = isLate(t, now);
    return (
      <article className={`pil-card${late ? " late" : ""}`} key={t.id} {...drag(t)}>
        <button className="pil-card-open" onClick={() => w.openTask(t.id)}>
          <span className="pil-card-top"><Plate value={c.plate} /><PriorityBadge value={t.priority} />{late && <span className="badge late">En retard</span>}</span>
          <b>{t.title}</b>
          <span className="pil-muted">{c.brand} {c.model}</span>
          <Category name={t.category} />
          {taskState(t) === "Bloquée" && <span className="warning-text">{blockText(t)}</span>}
          {(t.due_date || t.planned_start) && <span className="pil-muted"><CalendarDays size={12} /> {t.due_date ? `Pour le ${dateLabel(t.due_date)}` : `Prévue le ${dateLabel(dayKey(new Date(t.planned_start!)))}`} · {durationLabel(t.planned_minutes)}</span>}
        </button>
        {isOpen(t) && lead ? <QuickAssign task={t} /> : <span className="pil-muted">{name(t.assignee_id)}</span>}
        {t.members.length > 0 && <span className="pil-muted"><Users size={12} /> + {t.members.map((m) => name(m.person_id)).join(", ")}</span>}
        {extra}
      </article>
    );
  };

  return (
    <div className="pil">
      <div className="page-heading">
        <div>
          <div className="eyebrow">L’ATELIER EN ACTION</div>
          <h1>Pilotage de l’atelier</h1>
          <p>Qui fait quoi, ce qui bloque et ce qui est prêt à partir.</p>
        </div>
        <Link className="button secondary" to="/planning"><CalendarDays size={17} /> Planning jour et semaine</Link>
      </div>
      <div className="pil-tiles">
        {tiles.map((t) => {
          const vehicles = t.key === "prets" || t.key === "controle";
          const on = vehicles ? view === "vehicules" && search.focus === t.key : focused === t.key;
          return (
            <button key={t.key} className={`stat-card ${t.style}${on ? " on" : ""}`} aria-pressed={on} onClick={() => go(on ? { focus: undefined } : vehicles ? { focus: t.key, view: "vehicules" } : { focus: t.key, view: view === "vehicules" ? "statut" : view })}>
              <div className="stat-top"><span>{t.label}</span><span className="stat-icon"><t.icon size={18} /></span></div>
              <div className="stat-value">{t.value}</div>
            </button>
          );
        })}
      </div>
      <div className="vehicle-tabs quote-tabs" role="group" aria-label="Affichage du pilotage">
        {(Object.keys(views) as View[]).map((v) => <button key={v} aria-pressed={view === v} className={view === v ? "selected" : ""} onClick={() => go({ view: v, ...(vehicleFocus ? { focus: undefined } : {}) })}>{views[v]}</button>)}
      </div>
      <div className="subpage-toolbar">
        <select aria-label="Technicien des interventions" value={search.technician ?? ""} onChange={(e) => go({ technician: e.target.value || undefined })}>
          <option value="">Tous les techniciens</option>
          {assignablePeople(w.data.people).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
        </select>
        <select aria-label="Catégorie des interventions" value={search.category ?? ""} onChange={(e) => go({ category: e.target.value || undefined })}>
          <option value="">Toutes les catégories</option>
          {w.data.categories.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>

      {view === "statut" && (
        <div className="pil-board">
          {taskStates.map((s) => {
            const items = tasks.filter((t) => taskState(t) === s);
            return (
              <section className="kanban-column" key={s} aria-label={s} onDragOver={allowDrop} onDrop={(e) => { const t = dropped(e); if (t) move(t, s); }}>
                <div className="kanban-heading"><StatusBadge status={s} /><span>{items.length}</span></div>
                {items.map((t) =>
                  card(
                    t,
                    lead && (
                      <select className="pil-move" aria-label={`Déplacer ${t.title}`} value="" disabled={w.busy} onChange={(e) => move(t, e.target.value as TaskState)}>
                        <option value="">Déplacer vers…</option>
                        {taskStates.filter((x) => x !== s).map((x) => <option key={x}>{x}</option>)}
                      </select>
                    ),
                  ),
                )}
                {!items.length && <div className="empty-small">Aucune</div>}
              </section>
            );
          })}
        </div>
      )}
      {view === "equipe" && <TeamView tasks={tasks.filter(isOpen)} now={now} card={card} onDropTask={(e, id) => { const t = dropped(e); if (t && t.assignee_id !== (id || null) && isOpen(t)) void assign(t, id); }} />}
      {view === "vehicules" && <VehicleView list={(vehicleFocus ?? [...cases.values()]).filter((c) => (!search.technician && !search.category) || tasks.some((t) => t.case_id === c.id)).sort(casePriority)} now={now} lead={lead} />}
      {view === "liste" && <ListView tasks={tasks} cases={cases} now={now} lead={lead} />}
      {view === "temps" && <TimeView tasks={tasks} cases={cases} now={now} />}
      {dialog && <CommandDialog task={dialog.task} command={dialog.command} close={() => setDialog(null)} />}
    </div>
  );
}

function TeamView({ tasks, now, card, onDropTask }: { tasks: Task[]; now: number; card: (t: Task) => ReactNode; onDropTask: (e: DragEvent<HTMLElement>, personId: string) => void }) {
  const w = useWorkshop();
  const days = weekDays(nextWorkingDay(dayKey(new Date(now))));
  const people = w.data.people.filter((p) => p.assignable !== false);
  const none = tasks.filter((t) => needsAssignee(t, w.data));
  return (
    <div className="pil-board">
      <section className="kanban-column" aria-label="À affecter" onDragOver={allowDrop} onDrop={(e) => onDropTask(e, "")}>
        <div className="kanban-heading"><StatusBadge status="À affecter" /><span>{none.length}</span></div>
        {none.map((t) => card(t))}
        {!none.length && <div className="empty-small">Tout est affecté</div>}
      </section>
      {people.map((p) => {
        const own = tasks.filter((t) => workersOf(t).includes(p.id));
        const load = workload(p.id, w.data.tasks);
        const rate = occupancy(p.id, days, w.data.tasks, w.data.absences, w.data.planning).rate;
        return (
          <section className="kanban-column" key={p.id} aria-label={p.display_name} onDragOver={allowDrop} onDrop={(e) => onDropTask(e, p.id)}>
            <div className="kanban-heading"><span className="pil-person"><span className="pil-initials">{initials(p.display_name)}</span>{p.display_name}</span><span>{load.count}</span></div>
            <div className="pil-load">
              <span>{durationLabel(load.minutes)} restant · semaine {rate} %{rate > 100 ? " · surcharge" : ""}</span>
              <div className={`progress-track${rate > 100 ? " warning" : ""}`}><span style={{ width: `${Math.min(100, rate)}%` }} /></div>
            </div>
            {own.map((t) => card(t))}
            {!own.length && <div className="empty-small">Disponible</div>}
          </section>
        );
      })}
    </div>
  );
}

function VehicleView({ list, now, lead }: { list: Case[]; now: number; lead: boolean }) {
  const w = useWorkshop();
  return (
    <div className="pil-vehicles">
      {list.map((c) => {
        const tasks = w.data.tasks.filter((t) => t.case_id === c.id).sort(byPriority);
        return (
          <article className="section-card" key={c.id}>
            <div className="pil-vehicle-head">
              <button className="vehicle-link" onClick={() => w.openCase(c.id)} aria-label={`Ouvrir le dossier ${c.plate}`}><Plate value={c.plate} /><span>{c.brand} <b>{c.model}</b></span></button>
              <StatusBadge status={caseStatus(c, w.data.tasks)} />
              <CaseQuickEdit c={c} />
            </div>
            <Progress vehicle={c} tasks={w.data.tasks} />
            {caseStatus(c, w.data.tasks) === CONTROL && <button className="button primary small" onClick={() => w.openCase(c.id)}><ShieldCheck size={15} /> {lead ? "Faire le contrôle qualité" : "Voir le contrôle qualité"}</button>}
            <CaseTeam c={c} />
            <p className="pil-muted">{c.client_name}{c.expected_return_date ? ` · restitution prévue le ${dateLabel(c.expected_return_date)}` : " · restitution non fixée"}</p>
            <ul className="pil-lines">
              {tasks.map((t) => (
                <li key={t.id}>
                  <button className="pil-line-open" onClick={() => w.openTask(t.id)}><b>{t.title}</b>{isLate(t, now) && <span className="badge late">En retard</span>}</button>
                  <StatusBadge status={taskState(t)} />
                  {isOpen(t) && lead ? <QuickAssign task={t} /> : <span className="pil-muted">{w.data.people.find((p) => p.id === t.assignee_id)?.display_name ?? "Non affectée"}</span>}
                </li>
              ))}
            </ul>
            {!tasks.length && <p className="form-hint">{c.quote_validated_at ? "Aucune intervention : ouvrez le dossier pour en ajouter." : "Devis à valider avant les interventions."}</p>}
          </article>
        );
      })}
      {!list.length && <div className="empty-small">Aucun véhicule dans cette vue.</div>}
    </div>
  );
}

/** Responsable et priorité d’un véhicule, modifiables directement dans une liste. */
export function CaseQuickEdit({ c }: { c: Case }) {
  const w = useWorkshop();
  const { followup } = usePilotage();
  const lead = DEMO_BUILD || isLead(w.role);
  const off = w.busy || !!c.returned_at;
  return (
    <span className="pil-quick" onClick={(e) => e.stopPropagation()}>
      <select aria-label={`Responsable de ${c.plate}`} value={c.manager_id ?? ""} disabled={off || !lead} onChange={(e) => void followup(c.id, { manager_id: e.target.value })}>
        <option value="">Sans responsable</option>
        {w.data.people.filter((p) => p.active !== false || p.id === c.manager_id).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
      </select>
      <select className={`prio-${c.priority ?? "normale"}`} aria-label={`Priorité de ${c.plate}`} value={c.priority ?? "normale"} disabled={off || !(DEMO_BUILD || isSupervisor(w.role))} onChange={(e) => void followup(c.id, { priority: e.target.value as Priority })}>
        {priorities.map((p) => <option key={p} value={p}>{priorityLabels[p]}</option>)}
      </select>
    </span>
  );
}

/** Toutes les interventions en tableau : affectation directe, statut et progression. */
function ListView({ tasks, cases, now, lead }: { tasks: Task[]; cases: Map<string, Case>; now: number; lead: boolean }) {
  const w = useWorkshop();
  const name = useNames();
  const rows = [...tasks].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)));
  return (
    <section className="section-card">
      <div className="table-scroll">
        <table className="rates-table pil-table pil-list">
          <thead><tr><th>Véhicule</th><th>Intervention</th><th>Technicien</th><th>Statut</th><th>Progression</th><th>Échéance</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td><button className="text-button" onClick={() => w.openCase(t.case_id)}>{cases.get(t.case_id)?.plate}</button></td>
                <td><button className="text-button" onClick={() => w.openTask(t.id)}>{t.title}</button>{isLate(t, now) && <span className="badge late">En retard</span>}</td>
                <td>{isOpen(t) && lead ? <QuickAssign task={t} /> : name(t.assignee_id)}{t.members.length > 0 && <span className="pil-muted">+ {t.members.map((m) => name(m.person_id)).join(", ")}</span>}</td>
                <td><StatusBadge status={taskState(t)} /></td>
                <td><TaskProgress task={t} now={now} /></td>
                <td>{t.due_date ? dateLabel(t.due_date) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <div className="empty-small">Aucune intervention dans cette vue.</div>}
    </section>
  );
}

function TimeView({ tasks, cases, now }: { tasks: Task[]; cases: Map<string, Case>; now: number }) {
  const w = useWorkshop();
  const name = useNames();
  const rows = tasks.map((t) => ({ t, seconds: elapsedSeconds(t, now) })).filter((r) => r.seconds > 0 || !isOpen(r.t));
  const planned = rows.reduce((s, r) => s + r.t.planned_minutes, 0);
  const real = rows.reduce((s, r) => s + r.seconds, 0) / 60;
  return (
    <section className="section-card">
      <div className="section-row"><h2>Temps estimé et temps réel</h2><span className="pil-muted">{durationLabel(real)} réels pour {durationLabel(planned)} prévus</span></div>
      <p>Interventions commencées ou terminées des véhicules présents à l’atelier.</p>
      <div className="table-scroll">
        <table className="rates-table pil-table">
          <thead><tr><th>Intervention</th><th>Véhicule</th><th>Équipe</th><th>Statut</th><th>Prévu</th><th>Réel</th><th>Écart</th></tr></thead>
          <tbody>
            {rows.map(({ t, seconds }) => {
              const gap = drift(t, seconds);
              return (
                <tr key={t.id}>
                  <td><button className="text-button" onClick={() => w.openTask(t.id)}>{t.title}</button></td>
                  <td>{cases.get(t.case_id)?.plate}</td>
                  <td>{workersOf(t).map(name).join(", ") || "Non affectée"}</td>
                  <td><StatusBadge status={taskState(t)} /></td>
                  <td>{durationLabel(t.planned_minutes)}</td>
                  <td>{seconds ? durationLabel(seconds / 60) : "Non mesuré"}</td>
                  <td className={gap > 10 && seconds ? "warning-text" : ""}>{seconds && (gap > 0 || !isOpen(t)) ? `${gap > 0 ? "+" : ""}${gap} %` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <div className="empty-small">Aucun temps enregistré pour le moment.</div>}
    </section>
  );
}
