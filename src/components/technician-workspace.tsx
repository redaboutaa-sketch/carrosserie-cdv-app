import { useState } from "react";
import { AlertTriangle, CalendarDays, Check, ChevronRight, ClipboardList, Users } from "lucide-react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { Category, Plate, PriorityBadge, Progress, ReadyBadge, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { planSummary } from "@/components/plan-form";
import { TaskActions, TimerLine, useNow } from "@/components/pilotage/task-actions";
import { useNames } from "@/components/pilotage/people";
import { durationLabel, isLate, workersOf } from "@/lib/planning";
import { blockText, byPriority, casePriority, isForToday, isOpen, startHold, taskState } from "@/lib/pilotage";
import { caseStatus, type Task } from "@/lib/workshop";

const tabs = { jour: "Aujourd’hui", suite: "À venir", vehicules: "Mes véhicules", historique: "Historique" } as const;
type Tab = keyof typeof tabs;

export function TechnicianWorkspace() {
  const w = useWorkshop();
  const now = useNow(false);
  const name = useNames();
  const [tab, setTab] = useState<Tab>("jour");
  const me = w.user?.id ?? "";
  const cases = new Map(w.data.cases.map((c) => [c.id, c]));
  const mine = w.data.tasks.filter((t) => workersOf(t).includes(me));
  const active = mine.filter((t) => isOpen(t) && cases.has(t.case_id) && !cases.get(t.case_id)?.returned_at && !cases.get(t.case_id)?.closed_at).sort((a, b) => Number(b.status === "En cours de réparation") - Number(a.status === "En cours de réparation") || byPriority(a, b));
  const today = now === null ? [] : active.filter((t) => isForToday(t, now) && !startHold(t, cases.get(t.case_id)));
  const next = now === null ? [] : active.filter((t) => !isForToday(t, now) || !!startHold(t, cases.get(t.case_id)));
  const done = mine.filter((t) => !isOpen(t)).sort((a, b) => (b.finished_at ?? "").localeCompare(a.finished_at ?? ""));
  const vehicles = w.data.cases.filter((c) => !c.returned_at && !c.closed_at && (c.manager_id === me || c.member_ids?.includes(me) || active.some((t) => t.case_id === c.id))).sort(casePriority);
  const counts: Record<Tab, number> = { jour: today.length, suite: next.length, vehicules: vehicles.length, historique: done.length };

  const card = (task: Task) => {
    const c = cases.get(task.case_id);
    if (!c) return null;
    const state = taskState(task);
    const team = workersOf(task).filter((id) => id !== me);
    return (
      <article className="section-card" key={task.id}>
        <div className="pil-tech-head">
          <Plate value={c.plate} />
          <StatusBadge status={state} />
          <ReadyBadge task={task} />
          <PriorityBadge value={task.priority} />
          {now !== null && isLate(task, now) && !startHold(task, c) && <span className="badge late">En retard</span>}
        </div>
        <h2>{task.title}</h2>
        <p>{c.brand} {c.model} · {c.client_name}</p>
        <Category name={task.category} />
        <ul className="pil-facts">
          <li><CalendarDays size={15} /> {now === null ? "" : planSummary(task)}{task.due_date ? ` · à terminer pour le ${dateLabel(task.due_date)}` : ""}</li>
          {team.length > 0 && <li><Users size={15} /> Avec {team.map(name).join(", ")}</li>}
        </ul>
        {task.description && <p className="detail-reason">{task.description}</p>}
        {state === "Bloquée" && <div className="alert-box"><AlertTriangle size={18} /><div><b>Intervention bloquée</b><p>{blockText(task)}{task.delivery_date ? ` · arrivée prévue le ${dateLabel(task.delivery_date)}` : ""}</p></div></div>}
        <TimerLine task={task} />
        <TaskActions task={task} />
        <button className="button secondary pil-wide" onClick={() => w.openTask(task.id)}>Commentaires, photos et détails <ChevronRight size={17} /></button>
      </article>
    );
  };
  const list = tab === "jour" ? today : next;

  return (
    <WorkshopShell>
      <div className="pil pil-tech">
        <div className="page-heading">
          <div>
            <div className="eyebrow">MON TRAVAIL À L’ATELIER</div>
            <h1>Mes interventions</h1>
            <p>Les interventions et les véhicules qui vous sont affectés.</p>
          </div>
          <span className="badge active"><ClipboardList size={14} /> {active.length} à traiter</span>
        </div>
        <div className="edl-tabs pil-tech-tabs" role="tablist">
          {(Object.keys(tabs) as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{tabs[t]} <span>{counts[t]}</span></button>)}
        </div>
        {(tab === "jour" || tab === "suite") && (
          <section aria-label={tabs[tab]}>
            {list.map(card)}
            {now !== null && !list.length && (
              <div className="empty-state">
                <Check size={32} />
                <h2>{tab === "jour" ? "Rien de prévu aujourd’hui" : "Aucune intervention à venir"}</h2>
                <p>{tab === "jour" && next.length ? "Vos prochaines interventions sont dans « À venir »." : "Le chef d’atelier vous affectera la prochaine intervention."}</p>
              </div>
            )}
          </section>
        )}
        {tab === "vehicules" && (
          <section aria-label={tabs.vehicules}>
            {vehicles.map((c) => (
              <button className="section-card pil-vehicle" key={c.id} onClick={() => w.openCase(c.id)}>
                <span className="pil-tech-head"><Plate value={c.plate} /><StatusBadge status={caseStatus(c, w.data.tasks)} /><PriorityBadge value={c.priority} />{c.manager_id === me && <span className="badge active">Responsable</span>}</span>
                <b>{c.brand} {c.model}</b>
                <span className="pil-muted">{c.expected_return_date ? `Restitution prévue le ${dateLabel(c.expected_return_date)}` : "Restitution non fixée"}</span>
                <Progress vehicle={c} tasks={w.data.tasks} />
              </button>
            ))}
            {!vehicles.length && <div className="empty-small">Aucun véhicule ne vous est affecté.</div>}
          </section>
        )}
        {tab === "historique" && (
          <section className="section-card" aria-label={tabs.historique}>
            {done.map((t) => {
              const c = cases.get(t.case_id);
              return (
                <button className="notice-row" key={t.id} onClick={() => w.openTask(t.id)}>
                  <StatusBadge status={taskState(t)} />
                  <div>
                    <b>{t.title}</b>
                    <p>{c ? `${c.plate} · ${c.brand} ${c.model}` : "Dossier véhicule"}{t.finished_at ? ` · le ${new Date(t.finished_at).toLocaleDateString("fr-FR")}` : ""} · {durationLabel(t.worked_seconds / 60)} travaillé / {durationLabel(t.planned_minutes)} prévu</p>
                  </div>
                  <ChevronRight size={17} />
                </button>
              );
            })}
            {!done.length && <div className="empty-small">Vos interventions terminées apparaîtront ici.</div>}
          </section>
        )}
      </div>
    </WorkshopShell>
  );
}
