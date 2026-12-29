import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useWorkshop } from "@/components/workshop-provider";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead } from "@/lib/roles";
import { assignablePeople, isReceived, priorities, priorityLabels, type Priority, type Task } from "@/lib/workshop";
import { minutesOf, taskSlot, timeOf, toIso } from "@/lib/planning";
import { assignmentWarnings, dependencyChoices, type TaskInput } from "@/lib/pilotage";
import { damageTypes, numbered } from "@/lib/inspections";
import { viewLabels } from "@/lib/vehicle-silhouettes";
import { PeoplePicker, PersonOptions } from "./people";
import { useReception } from "./reception";
import { usePilotage } from "./use-pilotage";

export type TaskPrefill = { title?: string; category?: string; damage_ids?: string[] };

/** Création et modification d’une intervention. L’essentiel d’abord ; le reste est replié. */
export function TaskForm({ caseId, task, prefill, onDone }: { caseId: string; task?: Task; prefill?: TaskPrefill; onDone: () => void }) {
  const w = useWorkshop();
  const { saveTask, warn } = usePilotage();
  const lead = DEMO_BUILD || isLead(w.role);
  const slot = task ? taskSlot(task) : null;
  const c = w.data.cases.find((x) => x.id === caseId);
  // Avant l’accord sur le devis, seuls le diagnostic et le démontage sont proposés (le remontage reste refusé par la base sauf devis refusé).
  const allowed = !DEMO_BUILD && c && !c.quote_validated_at ? w.data.categories.filter((x) => w.data.earlyCategories.includes(x) || x === "Remontage") : w.data.categories;
  const categories = [...new Set([...(task ? [task.category] : []), ...allowed])];
  const [f, setF] = useState({
    title: task?.title ?? prefill?.title ?? "",
    description: task?.description ?? "",
    category: task?.category ?? (prefill?.category && categories.includes(prefill.category) ? prefill.category : undefined) ?? categories[0] ?? "",
    assignee: task?.assignee_id ?? "",
    members: task?.members.map((m) => m.person_id) ?? [],
    priority: task?.priority ?? ("normale" as Priority),
    day: slot?.day ?? "",
    time: slot ? timeOf(slot.start) : w.data.planning.opening_start,
    due: task?.due_date ?? "",
    hours: String(Math.floor((task?.planned_minutes ?? 60) / 60)),
    minutes: String((task?.planned_minutes ?? 60) % 60),
    workstation: task?.workstation ?? "",
    depends: task?.depends_on ?? [],
    damages: task?.damage_ids ?? prefill?.damage_ids ?? [],
    extra: false,
  });
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const planned = (Number(f.hours) || 0) * 60 + (Number(f.minutes) || 0);
  const start = f.day && f.time ? toIso(f.day, minutesOf(f.time)) : "";
  const choices = dependencyChoices(task?.id ?? null, caseId, w.data.tasks);
  const damages = numbered(useReception(caseId).data?.damages ?? []);
  const stations = [...new Set([...w.data.planning.workstations, ...(f.workstation ? [f.workstation] : [])])];
  const members = f.members.filter((id) => id !== f.assignee);
  const draft = {
    ...(task ?? ({ id: "nouvelle", case_id: caseId, status: "À faire", worked_seconds: 0, timer_started_at: null } as Task)),
    assignee_id: f.assignee || null,
    members: members.map((person_id) => ({ person_id, timer_started_at: null })),
    planned_start: start || null,
    planned_minutes: planned,
    workstation: f.workstation,
  } as Task;
  const warnings = assignmentWarnings(draft, w.data.tasks, w.data.absences, w.data.planning);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function submit() {
    const input: TaskInput = {
      priority: f.priority,
      planned_start: start,
      planned_minutes: String(planned),
      due_date: f.due,
      workstation: f.workstation,
      // L’accueil planifie ; le travail demandé et les personnes restent à l’encadrement après la création.
      ...(lead || !task ? { title: f.title, description: f.description, category: f.category, depends_on: f.depends, damage_ids: f.damages } : {}),
      ...(lead ? { assignee_id: f.assignee, member_ids: members } : {}),
      ...(!task && f.extra ? { needs_quote: true } : {}),
    };
    if (await saveTask(task?.id ?? null, caseId, input)) {
      if (lead && f.assignee) warn(draft);
      onDone();
    }
  }

  const extra = f.workstation || f.depends.length || f.damages.length || members.length;
  return (
    <form
      className="pil-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="form-field">
        <span>Intitulé <b>*</b></span>
        <input required maxLength={200} value={f.title} disabled={!lead && !!task} placeholder="Ex. Débosseler l’aile avant gauche" onChange={(e) => set({ title: e.target.value })} />
      </label>
      <div className="form-grid">
        <label className="form-field">
          <span>Catégorie</span>
          <select value={f.category} disabled={!lead && !!task} onChange={(e) => set({ category: e.target.value })}>
            {categories.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Technicien principal</span>
          <select value={f.assignee} disabled={!lead} onChange={(e) => set({ assignee: e.target.value, ...(e.target.value ? {} : { members: [] }) })}>
            <option value="">À affecter plus tard</option>
            <PersonOptions task={{ category: f.category, planned_start: start || null, assignee_id: task?.assignee_id ?? null }} />
          </select>
        </label>
        <label className="form-field">
          <span>Priorité</span>
          <select value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
            {priorities.map((p) => <option key={p} value={p}>{priorityLabels[p]}</option>)}
          </select>
        </label>
        <div className="form-field">
          <span>Durée estimée</span>
          <div className="pil-duration">
            <input type="number" inputMode="numeric" min={0} max={100} aria-label="Heures estimées" value={f.hours} onChange={(e) => set({ hours: e.target.value })} /> h
            <input type="number" inputMode="numeric" min={0} max={59} step={5} aria-label="Minutes estimées" value={f.minutes} onChange={(e) => set({ minutes: e.target.value })} /> min
          </div>
        </div>
        <label className="form-field">
          <span>Début prévu</span>
          <input type="date" value={f.day} onChange={(e) => set({ day: e.target.value })} />
        </label>
        <label className="form-field">
          <span>Heure de début</span>
          <input type="time" step={900} value={f.time} disabled={!f.day} onChange={(e) => set({ time: e.target.value })} />
        </label>
        <label className="form-field">
          <span>À terminer au plus tard le</span>
          <input type="date" value={f.due} onChange={(e) => set({ due: e.target.value })} />
        </label>
      </div>
      <label className="form-field">
        <span>Description du travail</span>
        <textarea rows={2} maxLength={2000} value={f.description} disabled={!lead && !!task} onChange={(e) => set({ description: e.target.value })} />
      </label>
      {!DEMO_BUILD && !task && c && isReceived(c) && c.quote_validated_at && (
        <label className="plan-check"><input type="checkbox" checked={f.extra} onChange={(e) => set({ extra: e.target.checked })} /> Travail supplémentaire, absent du devis accepté : il attendra l’accord du client sur un devis complémentaire</label>
      )}
      <details className="pil-more" open={!!extra}>
        <summary>Renforts, poste, ordre des travaux et dommages</summary>
        {lead && f.assignee && (
          <PeoplePicker label="Collaborateurs supplémentaires" people={assignablePeople(w.data.people).filter((p) => p.id !== f.assignee)} value={members} onChange={(ids) => set({ members: ids })} />
        )}
        {lead && !f.assignee && <p className="form-hint">Choisissez d’abord un technicien principal pour ajouter des renforts.</p>}
        <label className="form-field">
          <span>Poste de travail ou pont</span>
          <select value={f.workstation} onChange={(e) => set({ workstation: e.target.value })}>
            <option value="">Aucun poste</option>
            {stations.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        {choices.length > 0 && (
          <fieldset className="pil-checks" disabled={!lead && !!task}>
            <legend>À faire après</legend>
            {choices.map((t) => (
              <label key={t.id}><input type="checkbox" checked={f.depends.includes(t.id)} onChange={() => set({ depends: toggle(f.depends, t.id) })} /> {t.title}</label>
            ))}
          </fieldset>
        )}
        {damages.length > 0 && (
          <fieldset className="pil-checks" disabled={!lead && !!task}>
            <legend>Dommages de la réception concernés</legend>
            {damages.map(({ damage: d, number }) => (
              <label key={d.id}><input type="checkbox" checked={f.damages.includes(d.id)} onChange={() => set({ damages: toggle(f.damages, d.id) })} /> N° {number} · {damageTypes[d.type]} · {viewLabels[d.view]}{d.note ? ` · ${d.note}` : ""}</label>
            ))}
          </fieldset>
        )}
      </details>
      {warnings.length > 0 && (
        <div className="alert-box" role="status">
          <AlertTriangle size={18} />
          <div><b>À vérifier</b><p>{warnings.join(" · ")}. Vous pouvez enregistrer quand même.</p></div>
        </div>
      )}
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onDone}>Annuler</button>
        <button className="button primary" disabled={w.busy || planned < 15}>{task ? "Enregistrer" : "Ajouter l’intervention"}</button>
      </div>
      {planned < 15 && <p className="form-hint">La durée estimée est d’au moins 15 minutes.</p>}
    </form>
  );
}
