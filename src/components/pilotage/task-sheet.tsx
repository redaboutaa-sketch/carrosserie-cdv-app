import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, CalendarDays, ChevronRight, PackagePlus, Users } from "lucide-react";
import { Modal } from "@/components/workshop-dialogs";
import { useWorkshop } from "@/components/workshop-provider";
import { Category, Plate, PriorityBadge, ReadyBadge, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { planSummary } from "@/components/plan-form";
import { DEMO_BUILD } from "@/lib/demo";
import { isSupervisor } from "@/lib/roles";
import { isLate, workersOf } from "@/lib/planning";
import { blockText, taskState } from "@/lib/pilotage";
import { useNames } from "./people";
import { ReceptionPanel } from "./reception";
import { TaskActions, TimerLine, useNow } from "./task-actions";
import { TaskComments, TaskTimes } from "./task-journal";
import { TaskForm } from "./task-form";

const tabs = { suivi: "Commentaires et photos", reception: "Réception", temps: "Temps", modifier: "Modifier" } as const;
type Tab = keyof typeof tabs;

/** Fiche d’une intervention, la même pour le technicien et l’encadrement ; les actions dépendent des droits. */
export function TaskSheet({ id }: { id: string }) {
  const w = useWorkshop();
  const name = useNames();
  const now = useNow(false);
  const [tab, setTab] = useState<Tab>("suivi");
  const close = () => w.openTask(null);
  const task = w.data.tasks.find((t) => t.id === id);
  const c = w.data.cases.find((x) => x.id === task?.case_id);
  if (!task || !c)
    return (
      <Modal title="Intervention" description="" close={close}>
        <p>{w.loading ? "Chargement…" : "Cette intervention n’est plus accessible : elle a pu être réaffectée ou son véhicule restitué."}</p>
      </Modal>
    );
  const state = taskState(task);
  const editable = !c.returned_at && (DEMO_BUILD || isSupervisor(w.role));
  return (
    <Modal wide title={task.title} description={`${c.brand} ${c.model} · ${c.client_name}`} close={close}>
      <div className="pil-sheet">
        <div className="detail-summary">
          <Plate value={c.plate} />
          <StatusBadge status={state} />
          <ReadyBadge task={task} />
          <PriorityBadge value={task.priority} />
          {now !== null && isLate(task, now) && <span className="badge late"><AlertTriangle size={12} /> En retard</span>}
          <Category name={task.category} />
        </div>
        {task.description && <p className="detail-reason">{task.description}</p>}
        <ul className="pil-facts">
          <li><Users size={15} /> {workersOf(task).length ? workersOf(task).map(name).join(", ") : "À affecter"}</li>
          <li><CalendarDays size={15} /> {now === null ? "" : planSummary(task)}{task.due_date ? ` · à terminer pour le ${dateLabel(task.due_date)}` : ""}</li>
        </ul>
        {state === "Bloquée" && (
          <div className="alert-box"><AlertTriangle size={18} /><div><b>Intervention bloquée</b><p>{blockText(task) || "Motif non renseigné"}{task.delivery_date ? ` · livraison le ${dateLabel(task.delivery_date)}` : ""}</p></div></div>
        )}
        {task.notes && <p className="task-notes">{task.notes}</p>}
        <TimerLine task={task} />
        <TaskActions task={task} />
        <div className="pil-links">
          <button className="text-button" onClick={() => { close(); w.openCase(c.id); }}>Ouvrir le dossier du véhicule <ChevronRight size={14} /></button>
          {!c.returned_at && (
            <Link className="text-button" to="/pieces" search={{ tab: "demandes", task: task.id, new: 1 }} onClick={() => { close(); w.openCase(null); }}><PackagePlus size={14} /> Demander une pièce</Link>
          )}
        </div>
        <div className="detail-tabs" role="tablist">
          {(Object.keys(tabs) as Tab[]).filter((t) => t !== "modifier" || editable).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{tabs[t]}</button>
          ))}
        </div>
        <div className="detail-body">
          {tab === "suivi" && <TaskComments task={task} />}
          {tab === "reception" && <ReceptionPanel caseId={c.id} only={task.damage_ids} />}
          {tab === "temps" && <TaskTimes task={task} />}
          {tab === "modifier" && <TaskForm key={task.id} caseId={c.id} task={task} onDone={() => setTab("suivi")} />}
        </div>
      </div>
    </Modal>
  );
}
