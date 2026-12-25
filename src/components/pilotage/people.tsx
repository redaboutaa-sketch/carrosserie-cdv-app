import { Check } from "lucide-react";
import { useWorkshop } from "@/components/workshop-provider";
import type { Person, Task } from "@/lib/workshop";
import { dayKey } from "@/lib/planning";
import { suggestPeople } from "@/lib/pilotage";
import { roleLabels } from "@/lib/roles";
import { usePilotage } from "./use-pilotage";

export const initials = (name: string) =>
  name.split(/\s+/).map((n) => n[0]).slice(0, 2).join("").toUpperCase();

export function useNames() {
  const w = useWorkshop();
  return (id: string | null | undefined) => w.data.people.find((p) => p.id === id)?.display_name ?? (id ? "Collaborateur" : "Non affectée");
}

/** Choix de plusieurs personnes par simple appui, utilisable avec des gants ou sur tablette. */
export function PeoplePicker({
  people,
  value,
  onChange,
  label,
}: {
  people: Person[];
  value: string[];
  onChange: (ids: string[]) => void;
  label: string;
}) {
  return (
    <fieldset className="pil-people">
      <legend>{label}</legend>
      {people.map((p) => {
        const on = value.includes(p.id);
        return (
          <button
            type="button"
            key={p.id}
            aria-pressed={on}
            className={on ? "on" : ""}
            onClick={() => onChange(on ? value.filter((id) => id !== p.id) : [...value, p.id])}
          >
            {on ? <Check size={15} /> : <span className="pil-initials">{initials(p.display_name)}</span>}
            {p.display_name}
            {p.role && <small>{roleLabels[p.role]}</small>}
          </button>
        );
      })}
      {!people.length && <p className="form-hint">Aucune autre personne disponible.</p>}
    </fieldset>
  );
}

/** Personnes affectables : la spécialité adaptée d’abord, les absents signalés. Personne n’est écarté. */
export function PersonOptions({ task }: { task: Parameters<typeof suggestPeople>[0] }) {
  const w = useWorkshop();
  const list = suggestPeople(task, w.data, dayKey(new Date()));
  const option = ({ person: p, absent }: (typeof list)[number]) => (
    <option key={p.id} value={p.id}>{p.display_name}{p.assignable === false ? " (indisponible)" : absent ? " (absent)" : ""}</option>
  );
  const fit = list.filter((x) => x.match);
  if (!fit.length) return <>{list.map(option)}</>;
  return (
    <>
      <optgroup label="Spécialité adaptée">{fit.map(option)}</optgroup>
      {fit.length < list.length && <optgroup label="Autres collaborateurs">{list.filter((x) => !x.match).map(option)}</optgroup>}
    </>
  );
}

/** Affectation en un geste depuis une carte ou une liste. */
export function QuickAssign({ task, disabled }: { task: Task; disabled?: boolean }) {
  const w = useWorkshop();
  const { assign } = usePilotage();
  return (
    <select
      className={`pil-assign ${task.assignee_id ? "" : "empty"}`}
      aria-label={`Technicien principal : ${task.title}`}
      value={task.assignee_id ?? ""}
      disabled={disabled || w.busy}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => void assign(task, e.target.value)}
    >
      <option value="">À affecter</option>
      <PersonOptions task={task} />
    </select>
  );
}
