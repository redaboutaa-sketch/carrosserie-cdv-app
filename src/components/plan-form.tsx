import { isLead } from "@/lib/roles";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useWorkshop } from "./workshop-provider";
import { assignablePeople, type Task } from "@/lib/workshop";
import { DEMO_BUILD } from "@/lib/demo";
import { conflicts, dayKey, durationLabel, minutesOf, taskSlot, timeOf, toIso } from "@/lib/planning";

export function planSummary(task: Task) {
  const duration = `durée prévue ${durationLabel(task.planned_minutes)}`;
  if (!task.planned_start) return `${task.urgent ? "Urgent · " : ""}Non planifiée · ${duration}`;
  const when = new Date(task.planned_start).toLocaleString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${task.urgent ? "Urgent · " : ""}Prévue ${when} · ${duration}${task.workstation ? ` · ${task.workstation}` : ""}`;
}

export function PlanForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const w = useWorkshop();
  const slot = taskSlot(task);
  const vehicleCase = w.data.cases.find((c) => c.id === task.case_id);
  const [day, setDay] = useState(slot?.day ?? "");
  const [time, setTime] = useState(slot ? timeOf(slot.start) : w.data.planning.opening_start);
  const [minutes, setMinutes] = useState(String(task.planned_minutes));
  const [assignee, setAssignee] = useState(task.assignee_id ?? "");
  const [workstation, setWorkstation] = useState(task.workstation);
  const [urgent, setUrgent] = useState(task.urgent);
  const [returnDate, setReturnDate] = useState(vehicleCase?.expected_return_date ?? "");
  const start = day && time ? toIso(day, minutesOf(time)) : "";
  const draft: Task = {
    ...task,
    planned_start: start || null,
    planned_minutes: Number(minutes) || task.planned_minutes,
    assignee_id: assignee || null,
    workstation,
  };
  const warnings = conflicts(
    w.data.tasks.map((t) => (t.id === task.id ? draft : t)),
    w.data.absences,
    w.data.planning,
  )[task.id];
  const stations = [...new Set([...w.data.planning.workstations, ...(task.workstation ? [task.workstation] : [])])];

  async function save(plannedStart: string) {
    try {
      await w.action("task_plan", task.id, {
        planned_start: plannedStart,
        planned_minutes: minutes,
        assignee_id: assignee,
        workstation,
        urgent: String(urgent),
        expected_return_date: returnDate,
      });
      onDone();
    } catch {
      // erreur déjà signalée par le fournisseur
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(start);
      }}
    >
      <div className="form-grid">
        <label className="form-field">
          <span>Jour du rendez-vous</span>
          <input type="date" value={day} min={dayKey(new Date(2020, 0, 1))} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Heure de début</span>
          <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Durée prévue (minutes)</span>
          <input type="number" min={15} max={6000} step={15} required value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Salarié affecté</span>
          <select value={assignee} disabled={!DEMO_BUILD && !isLead(w.role)} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Non assignée</option>
            {assignablePeople(w.data.people, task.assignee_id).map((p) => (
              <option key={p.id} value={p.id}>{p.display_name}</option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Poste de travail ou pont</span>
          <select value={workstation} onChange={(e) => setWorkstation(e.target.value)}>
            <option value="">Aucun poste</option>
            {stations.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Restitution prévue du véhicule</span>
          <input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
        </label>
      </div>
      <label className="plan-check">
        <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Intervention urgente
      </label>
      {warnings && (
        <div className="alert-box" role="alert">
          <AlertTriangle size={18} />
          <div>
            <b>Conflit de planning</b>
            <p>{warnings.join(" · ")}</p>
          </div>
        </div>
      )}
      <div className="modal-actions">
        {task.planned_start && (
          <button type="button" className="button secondary" disabled={w.busy} onClick={() => void save("")}>
            Retirer du planning
          </button>
        )}
        <button className="button primary" disabled={w.busy}>
          {day ? "Enregistrer le rendez-vous" : "Enregistrer sans date"}
        </button>
      </div>
    </form>
  );
}
