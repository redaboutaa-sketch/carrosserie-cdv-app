import { useState, type DragEvent, type ReactNode } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { CalendarDays, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { Category, Plate, PriorityBadge, Progress, ReadyBadge, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead, isSupervisor } from "@/lib/roles";
import { assignablePeople, caseStatus, CONTROL, isPresent, priorities, priorityLabels, READY, type Case, type Priority, type Task } from "@/lib/workshop";
import { absenceOn, dayKey, durationLabel, elapsedSeconds, isLate, isRunning, nextWorkingDay, occupancy, weekDays, workersOf } from "@/lib/planning";
import { blockText, boardCounts, byPriority, casePriority, drift, isOpen, needsAssignee, presentTasks, startHold, taskState, taskStates, workload, type Focus, type TaskState } from "@/lib/pilotage";
import { CaseTeam, TaskProgress } from "./assign";
import { QuickAssign, initials, useNames } from "./people";
import { CommandDialog, useNow } from "./task-actions";
import { usePilotage } from "./use-pilotage";
import { Skills } from "./person-load";
import { Planning } from "@/components/planning-page";

const route = getRouteApi("/atelier");
const views = { vehicules: "Par véhicule", collaborateurs: "Par collaborateur", liste: "Liste des interventions" } as const;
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
  const now = useNow(w.data.tasks.some(isRunning) && search.vue === "liste");
  const name = useNames();
  const { act, assign } = usePilotage();
  const [dialog, setDialog] = useState<{ task: Task; command: "block" | "reopen" } | null>(null);
  if (now === null) return <div className="empty-small">Chargement de l’atelier…</div>;

  const lead = DEMO_BUILD || isLead(w.role);
  const view: View = search.vue && search.vue in views ? (search.vue as View) : "vehicules";
  const columns = view === "liste" && search.affichage === "colonnes";
  const calendar = view === "collaborateurs" && search.affichage !== "charge";
  const go = (values: Partial<typeof search>) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...values }), resetScroll: false });
  const cases = new Map(w.data.cases.filter((c) => !c.returned_at && !c.closed_at).map((c) => [c.id, c]));
  const { tasks: all, focus, control, present, expected } = boardCounts(w.data, now);
  // « arret » : tout ce qui est à l’arrêt, quel qu’en soit le motif.
  const lists: Record<string, Task[]> = { ...focus, arret: [...focus.bloquees, ...focus.pieces] };
  const focused = search.focus ? lists[search.focus] : undefined;
  const controlOnly = search.focus === "controle";
  const tasks = (controlOnly ? all.filter((t) => control.some((c) => c.id === t.case_id)) : (focused ?? all))
    .filter((t) => (!search.technician || workersOf(t).includes(search.technician)) && (!search.category || t.category === search.category))
    .sort(byPriority);
  const filtered = !!(focused || search.technician || search.category);
  /** Rien à faire à l’atelier : véhicule prêt, affiché après les autres. */
  const idleCase = (c: Case) => caseStatus(c, w.data.tasks) === READY;
  const shown = (c: Case) => !filtered || tasks.some((t) => t.case_id === c.id);
  const awaited = controlOnly ? [] : expected.filter(shown);
  const vehicles = (controlOnly ? control : present).filter(shown).sort((a, b) => Number(idleCase(a)) - Number(idleCase(b)) || casePriority(a, b));

  const chips: { key: Focus | "controle"; label: string; value: number; warn?: boolean }[] = [
    { key: "aujourdhui", label: "Travaux du jour", value: focus.aujourdhui.length },
    { key: "a-affecter", label: "Non affectées", value: focus["a-affecter"].length },
    { key: "a-planifier", label: "Non planifiées", value: focus["a-planifier"].length },
    { key: "bloquees", label: "Bloquées", value: focus.bloquees.length, warn: true },
    { key: "pieces", label: "Pièces manquantes", value: focus.pieces.length, warn: true },
    { key: "retard", label: "En retard", value: focus.retard.length, warn: true },
    { key: "controle", label: "Contrôles à réaliser", value: control.length },
  ];

  /** Passe une carte d’une colonne à l’autre, à la souris ou par la liste « Déplacer vers ». */
  function move(task: Task, to: TaskState) {
    const from = taskState(task);
    if (from === to) return;
    const open = isOpen(task);
    if (to === "À affecter" && open && !isRunning(task)) return void assign(task, "");
    if (to === "À faire" && !open) return setDialog({ task, command: "reopen" });
    if (to === "À faire" && from === "À affecter") return w.openTask(task.id);
    const hold = startHold(task, cases.get(task.case_id));
    if (hold && (to === "En cours" || to === "Terminée")) return void toast.info(hold);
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
    const late = isLate(t, now) && isPresent(c);
    return (
      <article className={`pil-card${late ? " late" : ""}`} key={t.id} {...drag(t)}>
        <button className="pil-card-open" onClick={() => w.openTask(t.id)}>
          <span className="pil-card-top"><Plate value={c.plate} /><PriorityBadge value={t.priority} />{late && <span className="badge late">En retard</span>}</span>
          <b>{t.title}</b>
          <span className="pil-muted">{c.brand} {c.model}</span>
          {startHold(t, c) && <span className="warning-text">{startHold(t, c)}</span>}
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
          <h1>Atelier et planning</h1>
          <p>Affectez, planifiez et débloquez les travaux depuis la même page.</p>
        </div>
      </div>
      <div className="vehicle-tabs quote-tabs atl-views" role="group" aria-label="Affichage de l’atelier">
        {(Object.keys(views) as View[]).map((v) => <button key={v} aria-pressed={view === v} className={view === v ? "selected" : ""} onClick={() => go({ vue: v, affichage: undefined })}>{views[v]}</button>)}
      </div>
      {!calendar && (
        <div className="atl-chips" role="group" aria-label="Filtrer les travaux">
          {chips.map((t) => <button key={t.key} type="button" aria-pressed={search.focus === t.key} className={`${search.focus === t.key ? "on" : ""}${t.warn && t.value ? " warn" : ""}`} onClick={() => go({ focus: search.focus === t.key ? undefined : t.key })}>{t.label} <b>{t.value}</b></button>)}
        </div>
      )}
      <div className="subpage-toolbar">
        {view !== "vehicules" && (
          <div className="atl-switch" role="group" aria-label="Présentation">
            {(view === "liste" ? [["tableau", "Tableau"], ["colonnes", "Colonnes par statut"]] : [["calendrier", "Calendrier"], ["charge", "Charge et disponibilités"]]).map(([k, label]) => {
              const on = view === "liste" ? (k === "colonnes") === columns : (k === "calendrier") === calendar;
              return <button key={k} type="button" aria-pressed={on} className={`button small ${on ? "primary" : "secondary"}`} onClick={() => go({ affichage: k })}>{label}</button>;
            })}
          </div>
        )}
        {!calendar && <>
          <select aria-label="Technicien des interventions" value={search.technician ?? ""} onChange={(e) => go({ technician: e.target.value || undefined })}>
            <option value="">Tous les techniciens</option>
            {assignablePeople(w.data.people).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
          </select>
          <select aria-label="Catégorie des interventions" value={search.category ?? ""} onChange={(e) => go({ category: e.target.value || undefined })}>
            <option value="">Toutes les catégories</option>
            {w.data.categories.map((c) => <option key={c}>{c}</option>)}
          </select>
          {(filtered || controlOnly) && <button type="button" className="text-button" onClick={() => go({ focus: undefined, technician: undefined, category: undefined })}>Tout afficher</button>}
        </>}
      </div>

      {columns && (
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
      {calendar && <Planning search={{ view: search.periode, date: search.date, group: search.group, person: search.person }} go={({ view: periode, ...rest }) => go({ ...rest, ...(periode ? { periode } : {}) })} />}
      {view === "collaborateurs" && !calendar && <TeamView tasks={tasks.filter(isOpen)} now={now} card={card} onDropTask={(e, id) => { const t = dropped(e); if (t && t.assignee_id !== (id || null) && isOpen(t)) void assign(t, id); }} />}
      {view === "vehicules" && <VehicleView list={vehicles} now={now} lead={lead} />}
      {view === "vehicules" && awaited.length > 0 && <section aria-label="Véhicules attendus"><h2 className="atl-awaited">Véhicules attendus <span className="count-chip">{awaited.length}</span></h2><p className="form-hint">Travaux préparés après l’accord du client. Ces véhicules ne sont pas encore à l’atelier.</p><VehicleView list={awaited} now={now} lead={lead} /></section>}
      {view === "liste" && !columns && <ListView tasks={tasks} cases={cases} now={now} lead={lead} />}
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
        const load = workload(p.id, presentTasks(w.data));
        const away = absenceOn(p.id, dayKey(new Date(now)), w.data.absences);
        const managed = w.data.cases.filter((c) => isPresent(c) && c.manager_id === p.id);
        const rate = occupancy(p.id, days, w.data.tasks, w.data.absences, w.data.planning).rate;
        return (
          <section className="kanban-column" key={p.id} aria-label={p.display_name} onDragOver={allowDrop} onDrop={(e) => onDropTask(e, p.id)}>
            <div className="kanban-heading"><span className="pil-person"><span className="pil-initials">{initials(p.display_name)}</span>{p.display_name}</span><span>{load.count}</span></div>
            <Skills list={p.skills} />
            {away && <span className="badge warning">{away.kind} jusqu’au {new Date(`${away.end_date}T12:00:00`).toLocaleDateString("fr-FR")}</span>}
            <div className="pil-load">
              <span>{durationLabel(load.minutes)} restant · semaine {rate} %{rate > 100 ? " · surcharge" : ""}</span>
              <div className={`progress-track${rate > 100 ? " warning" : ""}`}><span style={{ width: `${Math.min(100, rate)}%` }} /></div>
            </div>
            {own.map((t) => card(t))}
            {managed.length > 0 && <span className="pil-muted">Responsable de {managed.map((c) => c.plate).join(", ")}</span>}
            {!own.length && <div className="empty-small">{away ? "Absent" : "Disponible"}</div>}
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
                  <button className="pil-line-open" onClick={() => w.openTask(t.id)}><b>{t.title}</b>{isPresent(c) && isLate(t, now) && <span className="badge late">En retard</span>}</button>
                  <StatusBadge status={taskState(t)} />
                  {isOpen(t) && lead ? <QuickAssign task={t} /> : <span className="pil-muted">{w.data.people.find((p) => p.id === t.assignee_id)?.display_name ?? "Non affectée"}</span>}
                </li>
              ))}
            </ul>
            {!tasks.length && <p className="form-hint">{c.quote_validated_at ? "Aucune intervention : ouvrez le dossier pour en ajouter." : "Devis à régulariser avant les interventions."}</p>}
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
  const off = w.busy || !!c.returned_at || !!c.closed_at;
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

/** Toutes les interventions en tableau : affectation directe, date, temps estimé et réalisé. */
function ListView({ tasks, cases, now, lead }: { tasks: Task[]; cases: Map<string, Case>; now: number; lead: boolean }) {
  const w = useWorkshop();
  const name = useNames();
  const rows = [...tasks].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)));
  const planned = rows.reduce((n, t) => n + t.planned_minutes, 0), real = rows.reduce((n, t) => n + elapsedSeconds(t, now), 0) / 60;
  return (
    <section className="section-card">
      {rows.length > 0 && <p className="dos-totals"><span><b>{rows.length}</b> intervention{rows.length > 1 ? "s" : ""}</span><span><b>{durationLabel(planned)}</b> estimées</span><span><b>{durationLabel(real)}</b> réalisées</span></p>}
      <div className="table-scroll">
        <table className="rates-table pil-table pil-list">
          <thead><tr><th>Véhicule</th><th>Intervention</th><th>Technicien</th><th>Statut</th><th>Réalisé / estimé</th><th>Prévue le</th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const seconds = elapsedSeconds(t, now), gap = drift(t, seconds);
              return (
                <tr key={t.id}>
                  <td><button className="text-button" onClick={() => w.openCase(t.case_id)}>{cases.get(t.case_id)?.plate}</button></td>
                  <td><button className="text-button" onClick={() => w.openTask(t.id)}>{t.title}</button>{cases.get(t.case_id) && isPresent(cases.get(t.case_id)!) && isLate(t, now) && <span className="badge late">En retard</span>}</td>
                  <td>{isOpen(t) && lead ? <QuickAssign task={t} /> : name(t.assignee_id)}{t.members.length > 0 && <span className="pil-muted atl-extra">avec {t.members.map((m) => name(m.person_id)).join(", ")}</span>}</td>
                  <td><ReadyBadge task={t} /><StatusBadge status={taskState(t)} /></td>
                  <td><TaskProgress task={t} now={now} />{!isOpen(t) && seconds > 0 && gap !== 0 && <small className={gap > 10 ? "warning-text" : "pil-muted"}>{durationLabel(seconds / 60)} pour {durationLabel(t.planned_minutes)} ({gap > 0 ? "+" : ""}{gap} %)</small>}</td>
                  <td>{t.planned_start ? new Date(t.planned_start).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : isOpen(t) ? <button className="text-button" onClick={() => w.openTask(t.id)}>À planifier</button> : "—"}{t.due_date && <span className="pil-muted atl-extra">pour le {dateLabel(t.due_date)}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <div className="empty-small">Aucune intervention dans cette vue.</div>}
    </section>
  );
}
