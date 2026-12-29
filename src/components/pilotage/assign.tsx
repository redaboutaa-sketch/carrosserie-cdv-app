import { useState } from "react";
import { Plus, UserPlus } from "lucide-react";
import { Modal } from "@/components/workshop-dialogs";
import { useWorkshop } from "@/components/workshop-provider";
import { Plate, Progress, ReadyBadge, StatusBadge } from "@/components/workshop-shared";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead, isSupervisor } from "@/lib/roles";
import { caseStatus, type Case, type Task, isExpected } from "@/lib/workshop";
import { durationLabel, elapsedSeconds, workersOf } from "@/lib/planning";
import { byPriority, isOpen, needsAssignee, taskProgress, taskState } from "@/lib/pilotage";
import { CaseFollowup } from "./case-followup";
import { QuickAssign, useNames } from "./people";
import { useNow } from "./task-actions";
import { TaskForm } from "./task-form";

/** Avancement d’une intervention : temps passé sur temps prévu, 100 % une fois terminée. */
export function TaskProgress({ task, now }: { task: Task; now: number | null }) {
  const seconds = now === null ? task.worked_seconds : elapsedSeconds(task, now);
  const pct = taskProgress(task, seconds);
  const over = isOpen(task) && seconds / 60 > task.planned_minutes;
  return (
    <span className="pil-progress" title={`${durationLabel(seconds / 60)} travaillé sur ${durationLabel(task.planned_minutes)} prévu`}>
      <span className={`progress-track${over ? " warning" : pct === 100 ? " success" : ""}`}><span style={{ width: `${pct}%` }} /></span>
      <small>{pct === 100 ? "100 %" : `${durationLabel(seconds / 60)} / ${durationLabel(task.planned_minutes)}`}</small>
    </span>
  );
}

/** Qui travaille sur le véhicule, et l’accès direct à l’affectation. À placer dans n’importe quelle liste. */
export function CaseTeam({ c, tasks }: { c: Case; tasks?: Task[] }) {
  const w = useWorkshop();
  const name = useNames();
  const own = (tasks ?? w.data.tasks).filter((t) => t.case_id === c.id);
  const people = [...new Set(own.filter(isOpen).flatMap(workersOf))];
  const waiting = own.filter((t) => isOpen(t) && needsAssignee(t, w.data)).length;
  const lead = DEMO_BUILD || isLead(w.role);
  return (
    <span className="pil-caseteam" onClick={(e) => e.stopPropagation()}>
      <span>{people.length ? people.map(name).join(", ") : own.length && !own.some(isOpen) ? "Travaux terminés" : "Aucun technicien affecté"}{waiting > 0 && <b> · {waiting} à affecter</b>}</span>
      {lead && !c.returned_at && <button type="button" className="text-button" aria-label={`Affecter ${c.plate}`} onClick={() => w.openAssign(c.id)}><UserPlus size={14} /> Affecter</button>}
    </span>
  );
}

/** Affectation complète d’un véhicule sur un seul écran : chaque choix est enregistré aussitôt. */
export function AssignDialog({ id }: { id: string }) {
  const w = useWorkshop();
  const name = useNames();
  const now = useNow(false);
  const [adding, setAdding] = useState(false);
  const c = w.data.cases.find((x) => x.id === id);
  const close = () => w.openAssign(null);
  if (!c) return <Modal title="Affecter" description="" close={close}><p>{w.loading ? "Chargement…" : "Ce dossier n’est plus accessible."}</p></Modal>;
  const tasks = w.data.tasks.filter((t) => t.case_id === id).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || byPriority(a, b));
  const lead = DEMO_BUILD || isLead(w.role);
  return (
    <Modal wide title={`Affecter ${c.brand} ${c.model}`} description={`${c.client_name} · chaque choix est enregistré aussitôt et la personne est prévenue dans l’application.`} close={close}>
      <div className="detail-summary"><Plate value={c.plate} /><StatusBadge status={caseStatus(c, w.data.tasks)} /><Progress vehicle={c} tasks={w.data.tasks} /></div>
      <h3>Interventions</h3>
      <ul className="pil-lines pil-assign-lines">
        {tasks.map((t) => (
          <li key={t.id}>
            <button type="button" className="pil-line-open" onClick={() => { close(); w.openTask(t.id); }}><b>{t.title}</b>{t.members.length > 0 && <span className="pil-muted">+ {t.members.map((m) => name(m.person_id)).join(", ")}</span>}</button>
            <ReadyBadge task={t} /><StatusBadge status={taskState(t)} />
            <TaskProgress task={t} now={now} />
            {isOpen(t) && lead && !c.returned_at ? <QuickAssign task={t} /> : <span className="pil-muted">{name(t.assignee_id)}</span>}
          </li>
        ))}
      </ul>
      {!tasks.length && <p className="form-hint">{c.quote_validated_at ? "Aucune intervention pour le moment." : "Le client doit accepter le devis avant la création des interventions."}</p>}
      {c.quote_validated_at && !c.returned_at && (DEMO_BUILD || isSupervisor(w.role)) && (adding ? (
        <div className="task-edit"><TaskForm caseId={id} onDone={() => setAdding(false)} /></div>
      ) : (
        <button type="button" className="button secondary dashed" onClick={() => setAdding(true)}><Plus size={16} /> Ajouter une intervention</button>
      ))}
      {isExpected(c) && <p className="form-hint">Véhicule pas encore réceptionné : l’affectation prépare le travail, sans le démarrer.</p>}
      <h3>Véhicule</h3>
      <CaseFollowup c={c} />
    </Modal>
  );
}
