import { useEffect, useState } from "react";
import { AlertTriangle, Check, Pause, Play, RotateCcw, ShieldCheck, Timer } from "lucide-react";
import { useWorkshop } from "@/components/workshop-provider";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead } from "@/lib/roles";
import type { Task } from "@/lib/workshop";
import { clock, durationLabel, elapsedSeconds, isRunning } from "@/lib/planning";
import { isOpen, startHold, taskState, waitingFor, type TaskCommand } from "@/lib/pilotage";
import { supabase } from "@/lib/supabase";
import { ReasonDialog } from "./reason-dialog";
import { usePilotage } from "./use-pilotage";

/** Heure courante, rafraîchie chaque seconde tant qu’un chronomètre tourne. Nulle au premier rendu (serveur). */
export function useNow(ticking: boolean) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), ticking ? 1000 : 60_000);
    return () => window.clearInterval(id);
  }, [ticking]);
  return now;
}

/** Ce que la personne connectée peut faire. L’interface s’y limite ; la base vérifie à nouveau. */
export function useTaskRights(task: Task) {
  const w = useWorkshop();
  const lead = DEMO_BUILD || isLead(w.role);
  const main = !!w.user && task.assignee_id === w.user.id;
  const mine = task.members.find((m) => m.person_id === w.user?.id);
  const c = w.data.cases.find((x) => x.id === task.case_id);
  const returned = !!c?.returned_at;
  const hold = isOpen(task) ? startHold(task, c) : "";
  // Le chef d’atelier agit sur le chronomètre du technicien principal ; chacun sinon sur le sien.
  const running = mine ? !!mine.timer_started_at : main ? !!task.timer_started_at : isRunning(task);
  const canStart = mine || main ? !running : lead && !!task.assignee_id && !task.timer_started_at;
  return { lead, worker: main || !!mine, returned, hold, running, canStart: canStart && !hold, canFinish: lead || main };
}

export function TimerLine({ task }: { task: Task }) {
  const now = useNow(isRunning(task));
  const state = taskState(task);
  const seconds = now === null ? task.worked_seconds : elapsedSeconds(task, now);
  const active = task.members.filter((m) => m.timer_started_at).length + (task.timer_started_at ? 1 : 0);
  return (
    <div className={`tech-timer ${state === "En cours" ? "running" : state === "En pause" ? "paused" : "idle"}`} role="timer" aria-label={`Temps travaillé sur ${task.title}`}>
      <Timer size={20} />
      <b>{clock(seconds)}</b>
      <span>
        {state === "En cours" ? (active > 1 ? `${active} chronomètres en cours` : "Chronomètre en cours") : state === "En pause" ? "En pause" : "Temps travaillé"} · prévu {durationLabel(task.planned_minutes)}
        {seconds / 60 > task.planned_minutes ? " · dépassé" : ""}
      </span>
    </div>
  );
}

const blockReasons = ["Pièce manquante ou non conforme", "Dommage caché découvert", "Accord du client ou de l’expert attendu", "Matériel indisponible"];

/** Dialogues avec motif, partagés par la fiche, le tableau et l’espace technicien. */
export function CommandDialog({ task, command, close }: { task: Task; command: "block" | "reopen"; close: () => void }) {
  const w = useWorkshop();
  const { act } = usePilotage();
  return command === "block" ? (
    <ReasonDialog
      title="Signaler un blocage"
      description={`${task.title} · le chronomètre s’arrête et l’encadrement est prévenu.`}
      label="Qu’est-ce qui bloque ?"
      confirm="Signaler le blocage"
      suggestions={blockReasons}
      parts
      busy={w.busy}
      onConfirm={(reason, parts) => act(task, "block", reason, parts)}
      close={close}
    />
  ) : (
    <ReasonDialog
      title="Rouvrir l’intervention"
      description={`${task.title} · le contrôle qualité du véhicule sera à refaire.`}
      label="Que reste-t-il à faire ?"
      confirm="Rouvrir"
      busy={w.busy}
      onConfirm={(reason) => act(task, "reopen", reason)}
      close={close}
    />
  );
}

export function TaskActions({ task }: { task: Task }) {
  const w = useWorkshop();
  const { act } = usePilotage();
  const r = useTaskRights(task);
  const [dialog, setDialog] = useState<"block" | "reopen" | null>(null);
  const state = taskState(task);
  const waiting = waitingFor(task, w.data.tasks);
  if (r.returned || !(r.lead || r.worker)) return null;
  const run = (command: TaskCommand) => () => void act(task, command);
  const refused = waiting.length > 0 && !r.lead;
  const [dropping, setDropping] = useState(false);
  return (
    <>
      {r.hold && (
        <div className="alert-box">
          <AlertTriangle size={18} />
          <div><b>{r.hold}</b><p>{task.quote_hold ? "Les travaux déjà acceptés continuent ; celui-ci commencera après l’accord sur le devis complémentaire." : "Le travail est préparé. Il pourra commencer dès que l’état des lieux d’entrée sera signé."}</p>
            {task.quote_hold && r.lead && !DEMO_BUILD && <button className="text-button" onClick={() => setDropping(true)}>Abandonner ce travail</button>}</div>
        </div>
      )}
      {waiting.length > 0 && isOpen(task) && (
        <div className="alert-box">
          <AlertTriangle size={18} />
          <div><b>À faire avant</b><p>{waiting.map((t) => t.title).join(", ")}</p></div>
        </div>
      )}
      <div className="pil-actions">
        {isOpen(task) && r.running && (
          <button className="button secondary" disabled={w.busy} onClick={run("pause")}><Pause size={20} /> Pause</button>
        )}
        {isOpen(task) && r.canStart && (
          <button className="button primary" disabled={w.busy || refused} onClick={run("start")}>
            <Play size={20} /> {state === "En pause" || state === "En cours" ? "Reprendre" : state === "Bloquée" ? "Débloquer et reprendre" : "Commencer"}
          </button>
        )}
        {isOpen(task) && r.canFinish && (state === "En cours" || state === "En pause") && (
          <button className="button success" disabled={w.busy || refused} onClick={run("finish")}><Check size={20} /> Terminer</button>
        )}
        {isOpen(task) && state !== "Bloquée" && !r.hold && (
          <button className="button secondary" disabled={w.busy} onClick={() => setDialog("block")}><AlertTriangle size={18} /> Signaler un blocage</button>
        )}
        {r.lead && state === "Terminée" && (
          <button className="button primary" disabled={w.busy} onClick={run("validate")}><ShieldCheck size={18} /> Valider le travail</button>
        )}
        {r.lead && !isOpen(task) && (
          <button className="button secondary" disabled={w.busy} onClick={() => setDialog("reopen")}><RotateCcw size={18} /> Rouvrir</button>
        )}
      </div>
      {dropping && <ReasonDialog title="Abandonner ce travail supplémentaire" description={`${task.title} · il est retiré du dossier et reste dans l’historique.`} label="Motif" confirm="Abandonner" suggestions={["Refusé par le client", "Finalement inutile"]} busy={w.busy}
        onConfirm={(reason) => w.run(() => supabase.rpc("drop_extra_task", { p_task: task.id, p_reason: reason }), null, "Travail abandonné").then(() => true, () => false)} close={() => setDropping(false)} />}
      {dialog && <CommandDialog task={task} command={dialog} close={() => setDialog(null)} />}
    </>
  );
}
