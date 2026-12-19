import { useEffect, useState } from "react";
import { Check, ChevronRight, ClipboardList, Pause, Play, Timer, Wrench, Zap } from "lucide-react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { Category, Plate, StatusBadge } from "@/components/workshop-shared";
import type { TaskStatus } from "@/lib/workshop";
import { clock, durationLabel, elapsedSeconds, timerState } from "@/lib/planning";
import { planSummary } from "@/components/plan-form";

export function TechnicianWorkspace() {
  const w = useWorkshop();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const myTasks = w.data.tasks.filter((task) => task.assignee_id === w.user?.id);
  const active = myTasks.filter((task) => {
    const vehicleCase = w.data.cases.find((c) => c.id === task.case_id);
    return vehicleCase && !vehicleCase.returned_at && task.status !== "Terminée";
  });
  const done = myTasks.filter((task) => task.status === "Terminée");
  active.sort(
    (a, b) =>
      Number(b.urgent) - Number(a.urgent) ||
      (a.planned_start ?? "9999").localeCompare(b.planned_start ?? "9999"),
  );
  // Le chronomètre est tenu par le serveur : l’écran ne fait que l’afficher, même après fermeture de l’application.
  const running = active.some((task) => task.timer_started_at);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  async function timer(taskId: string, action: "pause" | "resume") {
    setPendingId(taskId);
    try {
      await w.action("task_timer", taskId, { action });
    } catch {
      // Le fournisseur affiche déjà l’erreur.
    } finally {
      setPendingId(null);
    }
  }

  async function update(taskId: string, status: TaskStatus) {
    const task = myTasks.find((item) => item.id === taskId);
    if (!task) return;
    setPendingId(taskId);
    try {
      await w.action("task_status", taskId, {
        status,
        part: task.part,
        delivery_date: task.delivery_date ?? "",
        notes: task.notes,
      });
    } catch {
      // Le fournisseur affiche déjà l’erreur sans changer le statut affiché.
    } finally {
      setPendingId(null);
    }
  }

  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">MON TRAVAIL À L’ATELIER</div>
          <h1>Mes interventions</h1>
          <p>Mécanique et carrosserie : uniquement les interventions qui vous sont assignées.</p>
        </div>
        <span className="badge active"><ClipboardList size={14} /> {active.length} à traiter</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="section-card text-center">
          <div className="stat-value">{active.filter((task) => task.status === "En cours de réparation").length}</div>
          <p>En cours</p>
        </div>
        <div className="section-card text-center">
          <div className="stat-value">{active.filter((task) => task.status !== "En cours de réparation").length}</div>
          <p>À commencer ou à débloquer</p>
        </div>
      </div>

      <section className="mt-5 flex flex-col gap-4" aria-label="Mes interventions à traiter">
        {active.map((task) => {
          const c = w.data.cases.find((item) => item.id === task.case_id);
          if (!c) return null;
          const pending = pendingId === task.id || w.busy;
          const state = timerState(task);
          return (
            <article className="section-card" key={task.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <Plate value={c.plate} />
                  <h2 className="mt-3 text-xl font-bold">{task.title}</h2>
                  <p className="mt-1">{c.brand} {c.model} · {c.client_name}</p>
                </div>
                <StatusBadge status={state === "paused" ? "En pause" : task.status} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Category name={task.category} />
                {task.urgent && <span className="badge warning"><Zap size={12} /> Urgent</span>}
              </div>
              <p className="detail-reason">{now === null ? "" : planSummary(task)}</p>
              <div className={`tech-timer ${state}`} role="timer" aria-label={`Temps travaillé sur ${task.title}`}>
                <Timer size={20} />
                <b>{clock(now === null ? task.worked_seconds : elapsedSeconds(task, now))}</b>
                <span>
                  {state === "running" ? "Chronomètre en cours" : state === "paused" ? "En pause" : "Temps travaillé"} · prévu {durationLabel(task.planned_minutes)}
                </span>
              </div>
              {task.description && <p className="detail-reason">{task.description}</p>}
              {task.status === "En attente de pièces" && (
                <div className="alert-box">
                  <Wrench size={18} />
                  <div><b>Pièce attendue</b><p>{task.part || "Référence non renseignée"}{task.delivery_date ? ` · arrivée prévue le ${new Date(task.delivery_date).toLocaleDateString("fr-FR")}` : ""}</p></div>
                </div>
              )}
              <div className={`mt-5 grid gap-3 ${task.status === "En cours de réparation" ? "sm:grid-cols-[1fr_1fr_auto]" : "sm:grid-cols-[1fr_auto]"}`}>
                {task.status === "En cours de réparation" ? (
                  <>
                    {state === "running" ? (
                      <button className="button secondary min-h-12 text-base" disabled={pending} onClick={() => timer(task.id, "pause")}>
                        <Pause size={20} /> Pause
                      </button>
                    ) : (
                      <button className="button secondary min-h-12 text-base" disabled={pending} onClick={() => timer(task.id, "resume")}>
                        <Play size={20} /> Reprendre
                      </button>
                    )}
                    <button className="button primary min-h-12 text-base" disabled={pending} onClick={() => update(task.id, "Terminée")}>
                      <Check size={20} /> {pending ? "Enregistrement…" : "Terminer"}
                    </button>
                  </>
                ) : (
                  <button className="button primary min-h-12 text-base" disabled={pending} onClick={() => update(task.id, "En cours de réparation")}>
                    <Play size={20} /> {pending ? "Enregistrement…" : task.status === "En attente de pièces" ? "Pièces reçues · commencer" : "Commencer"}
                  </button>
                )}
                <button className="button secondary min-h-12" disabled={pending} onClick={() => w.openCase(c.id)}>
                  Détails <ChevronRight size={17} />
                </button>
              </div>
            </article>
          );
        })}
        {!active.length && (
          <div className="empty-state">
            <Check size={32} />
            <h2>Aucune intervention à traiter</h2>
            <p>L’accueil ou le responsable peut vous assigner la prochaine intervention.</p>
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="section-card mt-6">
          <h2>Mes interventions terminées <span className="count-chip">{done.length}</span></h2>
          {done.map((task) => {
            const c = w.data.cases.find((item) => item.id === task.case_id);
            return (
              <button className="notice-row" key={task.id} onClick={() => w.openCase(task.case_id)}>
                <StatusBadge status="Terminée" />
                <div><b>{task.title}</b><p>{c ? `${c.plate} · ${c.brand} ${c.model}` : "Dossier véhicule"} · {durationLabel(task.worked_seconds / 60)} travaillé / {durationLabel(task.planned_minutes)} prévu</p></div>
                <ChevronRight size={17} />
              </button>
            );
          })}
        </section>
      )}
    </WorkshopShell>
  );
}
