import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Calendar, Check, PackagePlus, User } from "lucide-react";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead, isSupervisor } from "@/lib/roles";
import { taskStatuses, type Task } from "@/lib/workshop";
import { blockText, isOpen, startHold, taskState } from "@/lib/pilotage";
import { workersOf } from "@/lib/planning";
import { useWorkshop } from "@/components/workshop-provider";
import { Field, payload } from "@/components/workshop-dialogs";
import { Category, PriorityBadge, ReadyBadge, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { TaskProgress } from "@/components/pilotage/assign";
import { QuickAssign } from "@/components/pilotage/people";
import { useNow } from "@/components/pilotage/task-actions";
import { TaskForm } from "@/components/pilotage/task-form";
import { PlanForm, planSummary } from "@/components/plan-form";

export function TaskCard({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const w = useWorkshop();
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [planning, setPlanning] = useState(false);
  const now = useNow(false);
  const hold = startHold(task, w.data.cases.find((c) => c.id === task.case_id));
  const lead = DEMO_BUILD || isLead(w.role);
  const canUpdate = lead || task.assignee_id === w.user?.id;
  return (
    <div className="task-card">
      <div className="task-title-row">
        <span className={`task-check ${task.status === "Terminée" ? "done" : ""}`}>
          <Check size={14} />
        </span>
        <div>
          <b>{task.title}</b>
          <p>{task.description}</p>
          {hold && isOpen(task) && <p className="warning-text">{hold}</p>}
        </div>
        <PriorityBadge value={task.priority} />
        <ReadyBadge task={task} />
        <StatusBadge status={taskState(task)} />
      </div>
      <div className="task-meta">
        <Category name={task.category} />
        <span>
          <User size={13} />
          {workersOf(task).map((id) => w.data.people.find((p) => p.id === id)?.display_name ?? "Collaborateur").join(", ") || "Non assignée"}
        </span>
        <TaskProgress task={task} now={now} />
        {canEdit && lead && isOpen(task) && <QuickAssign task={task} />}
        {task.status === "Bloquée" && <span className="warning-text">{blockText(task)}</span>}
        <button className="text-button" onClick={() => w.openTask(task.id)}>
          Ouvrir l’intervention
        </button>
        {task.part && task.status === "En attente de pièces" && (
          <span className="warning-text">
            {task.part}
            {task.delivery_date ? ` · livraison ${dateLabel(task.delivery_date)}` : ""}
          </span>
        )}
        {canEdit && canUpdate && (
          <button className="text-button" onClick={() => setEditing(!editing)}>
            {editing ? "Fermer" : "Mettre à jour"}
          </button>
        )}
        {canEdit && lead && (
          <button className="text-button" onClick={() => setAssigning(!assigning)}>
            {assigning ? "Fermer" : "Modifier ou ajouter un renfort"}
          </button>
        )}
        {canEdit && (DEMO_BUILD || isSupervisor(w.role)) && (
          <button className="text-button" onClick={() => setPlanning(!planning)}>
            <Calendar size={13} /> {planning ? "Fermer le planning" : task.planned_start ? "Modifier le rendez-vous" : "Planifier"}
          </button>
        )}
        {canEdit && (
          <Link className="text-button" to="/pieces" search={{ tab: "demandes", task: task.id, new: 1 }}>
            <PackagePlus size={13} /> Demander une pièce
          </Link>
        )}
      </div>
      <p className="task-notes">{planSummary(task)}</p>
      {planning && (
        <div className="task-edit">
          <PlanForm task={task} onDone={() => setPlanning(false)} />
        </div>
      )}
      {assigning && (
        <div className="task-edit">
          <TaskForm caseId={task.case_id} task={task} onDone={() => setAssigning(false)} />
        </div>
      )}
      {task.notes && <p className="task-notes">{task.notes}</p>}
      {editing && (
        <form
          className="task-edit"
          onSubmit={async (e) => {
            const p = payload(e);
            try {
              await w.action("task_status", task.id, p);
              setEditing(false);
            } catch {
              // erreur déjà signalée par le fournisseur
            }
          }}
        >
          <label className="form-field">
            <span>Statut de l’intervention</span>
            <select name="status" defaultValue={task.status}>
              {taskStatuses.filter((s) => !hold || s === task.status || !["En cours de réparation", "Terminée"].includes(s)).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <Field label="Pièce attendue" name="part" value={task.part} />
            <Field
              label="Date de livraison prévue"
              name="delivery_date"
              type="date"
              value={task.delivery_date ?? ""}
            />
          </div>
          <Field label="Motif du blocage (si l’intervention est bloquée)" name="block_reason" value={task.block_reason} />
          <label className="form-field">
            <span>Notes internes de l’intervention</span>
            <textarea name="notes" defaultValue={task.notes} maxLength={3000} />
          </label>
          <button disabled={w.busy} className="button primary small">
            Enregistrer la mise à jour
          </button>
        </form>
      )}
    </div>
  );
}
