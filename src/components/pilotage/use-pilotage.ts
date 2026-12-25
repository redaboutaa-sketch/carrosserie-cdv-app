import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { preparePhoto } from "@/lib/photo";
import { checkQuality } from "@/lib/ready-email.functions";
import { useWorkshop } from "@/components/workshop-provider";
import {
  assignmentWarnings,
  demoFollowup,
  demoSaveTask,
  demoTaskAction,
  type FollowupInput,
  type TaskCommand,
  type TaskInput,
} from "@/lib/pilotage";
import { demoAction, type Task } from "@/lib/workshop";

const done: Record<TaskCommand, string> = {
  start: "Chronomètre démarré",
  pause: "Intervention en pause",
  block: "Blocage signalé à l’encadrement",
  finish: "Intervention terminée",
  validate: "Intervention validée",
  reopen: "Intervention rouverte",
};

export type QualityPoint = { label: string; result: "conforme" | "non_conforme" | "non_applicable" };
export type Rework = { reopen: string[]; create: { title: string; category: string; assignee_id: string; planned_minutes: string; priority: "haute" } | null };

/** Écritures du pilotage. Chaque appel renvoie `true` s’il a abouti ; l’erreur est déjà affichée sinon. */
export function usePilotage() {
  const w = useWorkshop();
  const runCheck = useServerFn(checkQuality);
  const attempt = async (promise: Promise<void>) => {
    try {
      await promise;
      return true;
    } catch {
      return false;
    }
  };

  /** Prévient des conflits et surcharges après coup : le chef d’atelier garde la main. */
  function warn(task: Task) {
    const list = assignmentWarnings(task, w.data.tasks, w.data.absences, w.data.planning);
    if (list.length) toast.warning(`À vérifier : ${list.join(" · ").toLowerCase()}`);
  }

  async function saveTask(id: string | null, caseId: string, input: TaskInput) {
    const ok = await attempt(
      w.run(
        () => supabase.rpc("save_task", { p_id: id as string, p_case: caseId, p_data: input }),
        (d, now) => demoSaveTask(d, id, caseId, input, now),
        id ? "Intervention mise à jour" : "Intervention ajoutée",
      ),
    );
    return ok;
  }

  return {
    saveTask,
    /** Réaffectation rapide : le nouveau technicien devient principal, les renforts restent. */
    assign: async (task: Task, personId: string) => {
      const ok = await saveTask(task.id, task.case_id, {
        assignee_id: personId,
        ...(personId ? {} : { member_ids: [] }),
      });
      if (ok && personId) warn({ ...task, assignee_id: personId, members: task.members.filter((m) => m.person_id !== personId) });
      return ok;
    },
    warn,
    act: (task: Task, action: TaskCommand, reason = "", parts = false) =>
      attempt(
        w.run(
          () => supabase.rpc("task_action", { p_id: task.id, p_action: action, p_data: { reason, parts: String(parts) } }),
          (d, now) => demoTaskAction(d, task.id, action, reason, parts, now),
          done[action],
        ),
      ),
    followup: (caseId: string, input: FollowupInput) =>
      attempt(
        w.run(
          () => supabase.rpc("save_case_followup", { p_case: caseId, p_data: input }),
          (d, now) => demoFollowup(d, caseId, input, now),
          "Dossier mis à jour",
        ),
      ),
    comment: (taskId: string, body: string, files: string[]) =>
      attempt(w.run(() => supabase.rpc("add_task_comment", { p_task: taskId, p_body: body, p_files: files }), null, "Ajouté à l’intervention")),
    correctTime: (taskId: string, personId: string, minutes: number, reason: string) =>
      attempt(
        w.run(
          () => supabase.rpc("correct_task_time", { p_task: taskId, p_person: personId, p_minutes: minutes, p_reason: reason }),
          null,
          "Temps corrigé",
        ),
      ),
    /** Contrôle qualité : conforme, le client est prévenu une seule fois ; non conforme, les travaux reprennent. */
    quality: (caseId: string, ok: boolean, notes: string, photos: File[], rework: Rework = { reopen: [], create: null }, participation = "", checks: QualityPoint[] = []) =>
      attempt(
        w.run(
          async () => {
            const files: string[] = [];
            for (const photo of photos) {
              const path = `${caseId}/controle/${crypto.randomUUID()}.jpg`;
              const { error } = await supabase.storage.from("dossiers").upload(path, (await preparePhoto(photo)).full, { contentType: "image/jpeg" });
              if (error) throw new Error("La photo n’a pas pu être envoyée. Vérifiez la connexion puis réessayez.");
              files.push(path);
            }
            const mail = await runCheck({ data: { caseId, ok, notes, files, participation, checks, ...rework } });
            if (mail?.emailStatus === "sent") toast.success("Le client a été prévenu par e-mail");
            else if (mail) toast.warning(mail.message);
            return undefined;
          },
          ok ? (d, now) => demoAction(d, "quality", caseId, { notes }, now) : null,
          ok ? "Contrôle conforme · véhicule prêt à restituer" : "Non-conformité enregistrée · travaux à reprendre",
        ),
      ),
    authorizeReturn: (caseId: string, reason: string) =>
      attempt(
        w.run(
          () => supabase.rpc("authorize_return", { p_case: caseId, p_reason: reason }),
          null,
          reason ? "Restitution autorisée par dérogation" : "Dérogation annulée",
        ),
      ),
  };
}
