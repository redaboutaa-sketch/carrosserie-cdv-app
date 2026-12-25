import { isAdmin, isLead, isTechnician } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Package, Plus, Trash2, Zap } from "lucide-react";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";
import { Modal } from "./workshop-dialogs";
import { PlanForm, planSummary } from "./plan-form";
import { CaseTeam, TaskProgress } from "./pilotage/assign";
import { QuickAssign } from "./pilotage/people";
import { taskState } from "@/lib/pilotage";
import { TechnicianWorkspace } from "./technician-workspace";
import { Category, Plate, StatusBadge } from "./workshop-shared";
import { type Task } from "@/lib/workshop";
import {
  absenceOn,
  categorySlug,
  conflicts,
  dayKey,
  durationLabel,
  elapsedSeconds,
  freeSlots,
  isLate,
  isWorkingDay,
  lanes,
  minutesOf,
  nextWorkingDay,
  occupancy,
  parseDay,
  periodDays,
  planViews,
  shiftPeriod,
  snap,
  taskSlot,
  timeOf,
  toIso,
  workersOf,
  type PlanView,
} from "@/lib/planning";

const route = getRouteApi("/planning");
const viewLabels: Record<PlanView, string> = { jour: "Jour", semaine: "Semaine", mois: "Mois" };
const dayLabel = (key: string, long = false) =>
  parseDay(key).toLocaleDateString("fr-FR", long ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { weekday: "short", day: "numeric", month: "short" });

export function PlanningPage() {
  const w = useWorkshop();
  if (!DEMO_BUILD && isTechnician(w.role)) return <TechnicianWorkspace />;
  return (
    <WorkshopShell>
      <Planning />
    </WorkshopShell>
  );
}

function Planning() {
  const w = useWorkshop();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  // Les créneaux dépendent du fuseau du navigateur : le planning s’affiche après le chargement de la page.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const [editing, setEditing] = useState<string | null>(null);
  const [absenceOpen, setAbsenceOpen] = useState(false);
  const grab = useRef(0);

  if (now === null) return <div className="empty-small">Chargement du planning…</div>;

  const view: PlanView = planViews.find((v) => v === search.view) ?? "semaine";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(search.date ?? "") ? (search.date ?? "") : nextWorkingDay(dayKey(new Date(now)));
  const byStation = search.group === "poste";
  const person = search.person ?? "";
  const settings = w.data.planning;
  const open = minutesOf(settings.opening_start);
  const close = minutesOf(settings.opening_end);
  const scale = view === "jour" ? 1.6 : 1.1;
  const canAbsence = DEMO_BUILD || isAdmin(w.role);
  const go = (next: { view?: string; date?: string; group?: string; person?: string }) =>
    void navigate({ to: ".", search: (prev) => ({ ...prev, ...next }) });

  const cases = new Map(w.data.cases.filter((c) => !c.returned_at).map((c) => [c.id, c]));
  const tasks = w.data.tasks.filter((t) => cases.has(t.case_id));
  const unplanned = tasks
    .filter((t) => !t.planned_start && t.status !== "Terminée")
    .sort((a, b) => Number(b.urgent) - Number(a.urgent));
  const conflictMap = conflicts(tasks, w.data.absences, settings);
  const days = periodDays(view, date);
  const visible = tasks.filter((t) => {
    const slot = taskSlot(t);
    return slot && days.includes(slot.day) && (view === "jour" || !person || workersOf(t).includes(person));
  });
  const late = tasks.filter((t) => isLate(t, now));
  const alerts = tasks.filter((t) => conflictMap[t.id] || late.includes(t));
  const name = (id: string | null) => w.data.people.find((p) => p.id === id)?.display_name ?? "Non assignée";
  const editingTask = tasks.find((t) => t.id === editing);

  function plan(id: string, { assignee_id, ...patch }: Record<string, string>) {
    // Déplacer un rendez-vous ne change l’affectation que pour l’encadrement.
    if (assignee_id !== undefined && !workersOf(tasks.find((t) => t.id === id) ?? { assignee_id: null }).includes(assignee_id) && (DEMO_BUILD || isLead(w.role))) patch["assignee_id"] = assignee_id;
    void w.action("task_plan", id, patch).catch(() => undefined);
  }
  function startDrag(e: DragEvent<HTMLElement>, id: string, fromGrid: boolean) {
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
    grab.current = fromGrid ? e.clientY - e.currentTarget.getBoundingClientRect().top : 0;
  }
  function dropOnColumn(e: DragEvent<HTMLElement>, day: string, patch: Record<string, string>) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top - grab.current;
    const start = Math.min(Math.max(snap(open + y / scale), open), Math.max(open, close - 15));
    plan(id, { planned_start: toIso(day, start), ...patch });
  }
  function dropOnDay(e: DragEvent<HTMLElement>, day: string) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    const task = tasks.find((t) => t.id === id);
    if (task) plan(id, { planned_start: toIso(day, taskSlot(task)?.start ?? open) });
  }
  const allowDrop = (e: DragEvent<HTMLElement>) => e.preventDefault();

  function renderBlock(task: Task) {
    const c = cases.get(task.case_id);
    const slot = taskSlot(task);
    if (!c || !slot) return null;
    const waiting = task.status === "En attente de pièces";
    const worked = elapsedSeconds(task, now ?? 0);
    return (
      <>
        <span className="plan-block-time">
          {timeOf(slot.start)} – {timeOf(slot.end)}
          {task.urgent && <Zap size={11} aria-label="Urgent" />}
          {conflictMap[task.id] && <AlertTriangle size={11} aria-label="Conflit de planning" />}
          {waiting && <Package size={11} aria-label="Pièces en attente" />}
        </span>
        <b>{c.plate} · {task.title}</b>
        <span>{c.brand} {c.model} · {c.client_name}</span>
        <span>
          {byStation || view !== "jour" ? workersOf(task).map(name).join(", ") || "À affecter" : task.workstation || "Sans poste"} · {taskState(task)}
        </span>
        <span>
          {worked ? `${durationLabel(worked / 60)} travaillé / ` : ""}
          {durationLabel(task.planned_minutes)} prévu{waiting ? " · pièces en attente" : ""}
        </span>
      </>
    );
  }

  function renderColumn(day: string, items: Task[], patch: Record<string, string>, label: string) {
    const layout = lanes(
      items.flatMap((t) => {
        const slot = taskSlot(t);
        return slot ? [{ id: t.id, start: slot.start, end: slot.end }] : [];
      }),
    );
    return (
      <div
        className="plan-column"
        style={{ height: (close - open) * scale }}
        role="group"
        aria-label={label}
        onDragOver={allowDrop}
        onDrop={(e) => dropOnColumn(e, day, patch)}
      >
        {settings.break_start && settings.break_end && (
          <div
            className="plan-break"
            style={{ top: (minutesOf(settings.break_start) - open) * scale, height: (minutesOf(settings.break_end) - minutesOf(settings.break_start)) * scale }}
          >
            Pause
          </div>
        )}
        {items.map((task) => {
          const slot = taskSlot(task);
          const place = layout[task.id];
          if (!slot || !place) return null;
          const top = Math.max(0, slot.start - open) * scale;
          return (
            <button
              key={task.id}
              type="button"
              draggable
              onDragStart={(e) => startDrag(e, task.id, true)}
              onClick={() => setEditing(task.id)}
              className={`plan-block cat-${categorySlug(task.category)}${conflictMap[task.id] ? " conflict" : ""}${task.status === "Terminée" ? " done" : ""}`}
              style={{
                top,
                height: Math.max(30, Math.min(slot.end, close) * scale - Math.max(slot.start, open) * scale),
                left: `calc(${(place.lane / place.count) * 100}% + 2px)`,
                width: `calc(${100 / place.count}% - 4px)`,
              }}
              title={`${task.title} · ${planSummary(task)}`}
            >
              {renderBlock(task)}
            </button>
          );
        })}
      </div>
    );
  }

  const columns =
    view === "semaine"
      ? days.map((day) => ({
          key: day,
          day,
          title: dayLabel(day),
          note: person && absenceOn(person, day, w.data.absences) ? "Absent" : "",
          patch: {} as Record<string, string>,
          items: visible.filter((t) => taskSlot(t)?.day === day),
        }))
      : byStation
        ? [...settings.workstations, ""].map((station) => ({
            key: `station-${station}`,
            day: date,
            title: station || "Sans poste",
            note: "",
            patch: { workstation: station } as Record<string, string>,
            items: visible.filter((t) => t.workstation === station || (!station && !settings.workstations.includes(t.workstation))),
          }))
        : [...w.data.people.filter((p) => p.assignable !== false || visible.some((t) => workersOf(t).includes(p.id))).map((p) => p.id), ""].map((id) => {
            const absence = absenceOn(id, date, w.data.absences);
            const free = id ? freeSlots(id, date, tasks, w.data.absences, settings) : [];
            return {
              key: `person-${id}`,
              day: date,
              title: id ? name(id) : "Non assignée",
              note: absence
                ? absence.kind
                : id
                  ? free.length
                    ? `Libre ${free.slice(0, 2).map((s) => `${timeOf(s.start)}–${timeOf(s.end)}`).join(", ")}`
                    : "Complet"
                  : "",
              patch: { assignee_id: id } as Record<string, string>,
              items: visible.filter((t) => (id ? workersOf(t).includes(id) : !t.assignee_id)),
            };
          });
  const hours: number[] = [];
  for (let m = Math.ceil(open / 60) * 60; m < close; m += 60) hours.push(m);
  const title =
    view === "jour"
      ? dayLabel(date, true)
      : view === "semaine"
        ? `Semaine du ${dayLabel(days[0] ?? date)} au ${dayLabel(days[4] ?? date)}`
        : parseDay(date).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">L’ATELIER ORGANISÉ</div>
          <h1>Planning</h1>
          <p>Glissez une intervention sur un créneau, ou touchez-la pour la planifier.</p>
        </div>
        <span className="badge active"><CalendarDays size={13} /> {visible.length} interventions sur la période</span>
      </div>

      <div className="plan-toolbar">
        <div className="vehicle-tabs quote-tabs" role="group" aria-label="Affichage du planning">
          {planViews.map((v) => (
            <button key={v} className={view === v ? "selected" : ""} aria-pressed={view === v} onClick={() => go({ view: v })}>
              {viewLabels[v]}
            </button>
          ))}
        </div>
        <div className="plan-nav">
          <button className="pagination-button" aria-label="Période précédente" onClick={() => go({ date: shiftPeriod(view, date, -1) })}><ChevronLeft size={15} /></button>
          <button className="button secondary small" onClick={() => go({ date: nextWorkingDay(dayKey(new Date(now))) })}>Aujourd’hui</button>
          <button className="pagination-button" aria-label="Période suivante" onClick={() => go({ date: shiftPeriod(view, date, 1) })}><ChevronRight size={15} /></button>
          <b className="plan-title">{title}</b>
        </div>
        {view === "jour" ? (
          <select aria-label="Regrouper le planning" value={byStation ? "poste" : "salarie"} onChange={(e) => go({ group: e.target.value })}>
            <option value="salarie">Par salarié</option>
            <option value="poste">Par poste et pont</option>
          </select>
        ) : (
          <select aria-label="Salarié affiché" value={person} onChange={(e) => go({ person: e.target.value })}>
            <option value="">Tous les salariés</option>
            {w.data.people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
          </select>
        )}
      </div>
      <div className="plan-legend" aria-label="Couleurs des activités">
        {w.data.categories.map((c) => <Category key={c} name={c} />)}
      </div>

      <div className="plan-layout">
        <section className="plan-board" aria-label="Calendrier de l’atelier">
          {view === "mois" ? (
            <div className="plan-month">
              {["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi"].map((d) => <div className="plan-month-head" key={d}>{d}</div>)}
              {days.map((day) => {
                const items = visible.filter((t) => taskSlot(t)?.day === day).sort((a, b) => (taskSlot(a)?.start ?? 0) - (taskSlot(b)?.start ?? 0));
                const away = w.data.absences.filter((a) => a.start_date <= day && a.end_date >= day);
                const outside = parseDay(day).getMonth() !== parseDay(date).getMonth();
                return (
                  <div className={`plan-month-cell${outside ? " outside" : ""}`} key={day} onDragOver={allowDrop} onDrop={(e) => dropOnDay(e, day)}>
                    <button className="plan-month-day" onClick={() => go({ view: "jour", date: day })} aria-label={`Ouvrir le ${dayLabel(day, true)}`}>
                      {parseDay(day).getDate()}
                    </button>
                    {away.map((a) => <span className="plan-away" key={a.id}>{name(a.person_id)} · {a.kind}</span>)}
                    {items.slice(0, 4).map((t) => (
                      <button key={t.id} draggable onDragStart={(e) => startDrag(e, t.id, false)} onClick={() => setEditing(t.id)} className={`plan-chip cat-${categorySlug(t.category)}${conflictMap[t.id] ? " conflict" : ""}`}>
                        {timeOf(taskSlot(t)?.start ?? 0)} {cases.get(t.case_id)?.plate}
                      </button>
                    ))}
                    {items.length > 4 && <span className="plan-more">+ {items.length - 4} autres</span>}
                  </div>
                );
              })}
            </div>
          ) : !isWorkingDay(date) && view === "jour" ? (
            <div className="empty-small">L’atelier est fermé ce jour-là.</div>
          ) : (
            <div className="plan-scroll">
              <div className="plan-grid" style={{ gridTemplateColumns: `44px repeat(${columns.length}, minmax(${view === "jour" ? 170 : 132}px, 1fr))` }}>
                <div />
                {columns.map((col) => (
                  <div className="plan-col-head" key={col.key}>
                    <b>{col.title}</b>
                    {col.note && <span>{col.note}</span>}
                  </div>
                ))}
                <div className="plan-hours" style={{ height: (close - open) * scale }}>
                  {hours.map((m) => <span key={m} style={{ top: (m - open) * scale }}>{timeOf(m)}</span>)}
                </div>
                {columns.map((col) => {
                  const absent = view === "jour" && !byStation && absenceOn(col.patch["assignee_id"] ?? null, col.day, w.data.absences);
                  return (
                    <div key={col.key} className={absent ? "plan-absent" : ""} style={{ backgroundSize: `100% ${60 * scale}px`, backgroundPositionY: ((Math.ceil(open / 60) * 60 - open) * scale) }}>
                      {renderColumn(col.day, col.items, col.patch, col.title)}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {view === "jour" && byStation && settings.workstations.length === 0 && (
            <p className="form-hint">Aucun poste de travail n’est encore défini : ajoutez vos postes et ponts dans Paramètres → Horaires et postes.</p>
          )}
        </section>

        <aside className="plan-side">
          <section className="section-card" onDragOver={allowDrop} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (tasks.find((t) => t.id === id)?.planned_start) plan(id, { planned_start: "" }); }}>
            <h2>À planifier <span className="count-chip">{unplanned.length}</span></h2>
            {unplanned.map((t) => {
              const c = cases.get(t.case_id);
              return c ? (
                <div key={t.id} className="plan-todo-row">
                  <button draggable onDragStart={(e) => startDrag(e, t.id, false)} onClick={() => setEditing(t.id)} className={`plan-todo cat-${categorySlug(t.category)}`}>
                    <b>{c.plate} · {t.title}</b>
                    <span>{c.brand} {c.model} · {name(t.assignee_id)}</span>
                    <span>{durationLabel(t.planned_minutes)} · {taskState(t)}{t.urgent ? " · Urgent" : ""}</span>
                  </button>
                  {(DEMO_BUILD || isLead(w.role)) && <QuickAssign task={t} />}
                </div>
              ) : null;
            })}
            {!unplanned.length && <p>Toutes les interventions ouvertes ont un créneau.</p>}
          </section>

          <section className="section-card">
            <h2>Alertes <span className="count-chip">{alerts.length}</span></h2>
            {alerts.map((t) => (
              <button key={t.id} className="plan-alert" onClick={() => setEditing(t.id)}>
                <AlertTriangle size={14} />
                <span><b>{cases.get(t.case_id)?.plate} · {t.title}</b>{[...(conflictMap[t.id] ?? []), ...(late.includes(t) ? ["En retard sur le créneau prévu"] : [])].join(" · ")}</span>
              </button>
            ))}
            {!alerts.length && <p>Aucun conflit ni retard.</p>}
          </section>

          <section className="section-card">
            <h2>Taux d’occupation</h2>
            {w.data.people.filter((p) => p.assignable !== false).map((p) => {
              const o = occupancy(p.id, days, tasks, w.data.absences, settings);
              return (
                <div className="plan-occupancy" key={p.id}>
                  <div><b>{p.display_name}</b><span>{o.rate} % · {durationLabel(o.planned)} / {durationLabel(o.available)}</span></div>
                  <div className={`progress-track${o.rate > 100 ? " warning" : ""}`}><span style={{ width: `${Math.min(100, o.rate)}%` }} /></div>
                </div>
              );
            })}
          </section>

          <section className="section-card">
            <div className="section-row">
              <h2>Congés et absences</h2>
              {canAbsence && <button className="text-button" onClick={() => setAbsenceOpen(true)}><Plus size={13} /> Ajouter</button>}
            </div>
            {w.data.absences.filter((a) => a.end_date >= (days[0] ?? date) && a.start_date <= (days[days.length - 1] ?? date)).map((a) => (
              <div className="plan-absence" key={a.id}>
                <span><b>{name(a.person_id)} · {a.kind}</b>{a.start_date === a.end_date ? dayLabel(a.start_date) : `${dayLabel(a.start_date)} → ${dayLabel(a.end_date)}`}{a.note ? ` · ${a.note}` : ""}</span>
                {canAbsence && <button className="icon-button" aria-label={`Supprimer l’absence de ${name(a.person_id)}`} onClick={() => void w.action("absence_delete", a.id, {}).catch(() => undefined)}><Trash2 size={14} /></button>}
              </div>
            ))}
            {!canAbsence && <p>Ajout réservé au responsable.</p>}
          </section>
        </aside>
      </div>

      {editingTask && (() => {
        const c = cases.get(editingTask.case_id);
        if (!c) return null;
        return (
          <Modal title={editingTask.title} description={planSummary(editingTask)} close={() => setEditing(null)} wide>
            <div className="detail-summary"><Plate value={c.plate} /><StatusBadge status={taskState(editingTask)} /><Category name={editingTask.category} /><TaskProgress task={editingTask} now={now} /></div>
            <dl className="plan-facts">
              <div><dt>Véhicule</dt><dd>{c.brand} {c.model}</dd></div>
              <div><dt>Client</dt><dd>{c.client_name}</dd></div>
              <div><dt>Salarié affecté</dt><dd>{workersOf(editingTask).map(name).join(", ") || "Non assignée"}</dd></div>
              <div><dt>Durée prévue</dt><dd>{durationLabel(editingTask.planned_minutes)}</dd></div>
              <div><dt>Temps réellement travaillé</dt><dd>{durationLabel(elapsedSeconds(editingTask, now) / 60)}</dd></div>
              <div><dt>Pièces</dt><dd>{editingTask.status === "En attente de pièces" ? `En attente${editingTask.part ? ` : ${editingTask.part}` : ""}${editingTask.delivery_date ? ` · livraison le ${parseDay(editingTask.delivery_date).toLocaleDateString("fr-FR")}` : ""}` : "Aucune pièce en attente"}</dd></div>
              <div><dt>Restitution prévue</dt><dd>{c.expected_return_date ? parseDay(c.expected_return_date).toLocaleDateString("fr-FR") : "Non renseignée"}</dd></div>
            </dl>
            <button className="text-button" onClick={() => { setEditing(null); w.openTask(editingTask.id); }}>Ouvrir l’intervention <ChevronRight size={13} /></button>{" "}
            <button className="text-button" onClick={() => { setEditing(null); w.openCase(c.id); }}>Ouvrir le dossier du véhicule <ChevronRight size={13} /></button>
            <div><CaseTeam c={c} /></div>
            <PlanForm key={editingTask.id} task={editingTask} onDone={() => setEditing(null)} />
          </Modal>
        );
      })()}

      {absenceOpen && (
        <Modal title="Ajouter un congé ou une absence" description="Le salarié n’apparaît plus comme disponible sur ces journées." close={() => setAbsenceOpen(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const p: Record<string, string> = {};
              for (const key of ["person_id", "kind", "start_date", "end_date", "note"]) p[key] = String(data.get(key) ?? "");
              try {
                await w.action("absence_save", null, p);
                setAbsenceOpen(false);
              } catch {
                // erreur déjà signalée par le fournisseur
              }
            }}
          >
            <div className="form-grid">
              <label className="form-field"><span>Salarié</span><select name="person_id" required>{w.data.people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>
              <label className="form-field"><span>Type</span><select name="kind"><option>Congé</option><option>Absence</option></select></label>
              <label className="form-field"><span>Du</span><input type="date" name="start_date" required defaultValue={date} /></label>
              <label className="form-field"><span>Au</span><input type="date" name="end_date" required defaultValue={date} /></label>
            </div>
            <label className="form-field"><span>Commentaire</span><input name="note" maxLength={500} /></label>
            <div className="modal-actions"><button className="button primary" disabled={w.busy}>Enregistrer</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
