import { useState } from "react";
import { useWorkshop } from "@/components/workshop-provider";
import { Plate, StatusBadge } from "@/components/workshop-shared";
import { absenceOn, dayKey, durationLabel, isLate, nextWorkingDay, occupancy, weekDays, workersOf } from "@/lib/planning";
import { byPriority, isOpen, presentTasks, skillLabels, taskState, workload } from "@/lib/pilotage";
import { TaskProgress } from "./assign";
import { useNow } from "./task-actions";

export function Skills({ list }: { list: string[] | undefined }) {
  return <span className="pil-skills">{list?.length ? list.map((s) => <span key={s} className="badge neutral">{skillLabels[s] ?? s}</span>) : <small className="pil-muted">Aucune spécialité renseignée</small>}</span>;
}

/** Charge de travail et interventions d’une personne, pour l’encadrement. */
export function PersonLoad({ id }: { id: string }) {
  const w = useWorkshop();
  const now = useNow(false);
  const [open, setOpen] = useState(false);
  if (now === null) return null;
  const cases = new Map(w.data.cases.filter((c) => !c.returned_at && !c.closed_at).map((c) => [c.id, c]));
  const active = w.data.tasks.filter((t) => cases.has(t.case_id));
  const tasks = active.filter((t) => isOpen(t) && workersOf(t).includes(id)).sort(byPriority);
  const managed = [...cases.values()].filter((c) => c.manager_id === id);
  const load = workload(id, presentTasks(w.data));
  const today = nextWorkingDay(dayKey(new Date(now)));
  const rate = occupancy(id, weekDays(today), active, w.data.absences, w.data.planning).rate;
  const absent = absenceOn(id, today, w.data.absences);
  return (
    <div className="pil-personload">
      <div className="pil-load">
        <span>
          {load.count ? `${load.count} intervention${load.count > 1 ? "s" : ""} · ${durationLabel(load.minutes)} restant` : "Aucune intervention ouverte"} · semaine {rate} %{rate > 100 ? " · surcharge" : ""}
          {absent ? ` · ${absent.kind} jusqu’au ${new Date(`${absent.end_date}T12:00:00`).toLocaleDateString("fr-FR")}` : ""}
        </span>
        <div className={`progress-track${rate > 100 ? " warning" : ""}`}><span style={{ width: `${Math.min(100, rate)}%` }} /></div>
      </div>
      {tasks.length + managed.length > 0 && <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Masquer" : "Voir ses interventions"}</button>}
      {open && (
        <ul className="pil-lines">
          {tasks.map((t) => (
            <li key={t.id}>
              <button type="button" className="pil-line-open" onClick={() => w.openTask(t.id)}><Plate value={cases.get(t.case_id)!.plate} /> <b>{t.title}</b>{isLate(t, now) && <span className="badge late">En retard</span>}</button>
              <StatusBadge status={taskState(t)} />
              <TaskProgress task={t} now={now} />
            </li>
          ))}
          {managed.map((c) => (
            <li key={c.id}><button type="button" className="pil-line-open" onClick={() => w.openCase(c.id)}><Plate value={c.plate} /> <b>Responsable du dossier</b></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
