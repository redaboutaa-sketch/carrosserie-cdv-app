import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Hammer, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { assignablePeople, type Case, type Task } from "@/lib/workshop";
import { dayKey, durationLabel } from "@/lib/planning";
import { isOpen, mergeWork, presentTasks, proposeWork, skillFor, skillLabels, splitWork, suggestPeople, workload, workPayload, type QuoteLine, type WorkItem } from "@/lib/pilotage";
import { useWorkshop } from "@/components/workshop-provider";
import { PeoplePicker, PersonOptions } from "@/components/pilotage/people";

/** Lignes des devis acceptés, sans prix. `todo` : main-d’œuvre pas encore prévue dans une intervention. */
export function useQuoteWork(c: Case, supervisor: boolean) {
  const w = useWorkshop();
  const on = !DEMO_BUILD && supervisor && !!c.quote_validated_at;
  const q = useQuery({
    queryKey: ["atelier", "devis-travaux", w.user?.id, c.id],
    enabled: on,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("quote_work", { p_case: c.id });
      if (error) throw new Error(error.message);
      return data as unknown as QuoteLine[];
    },
  });
  const lines = q.data ?? [];
  return { lines, todo: lines.filter((l) => l.type === "travail" && !l.task_id), loading: on && q.isLoading };
}

/** Répartition des travaux du devis. Rien n’est créé ni affecté sans la confirmation de l’encadrement. */
export function QuoteWork({ c, lines, tasks, lead }: { c: Case; lines: QuoteLine[]; tasks: Task[]; lead: boolean }) {
  const w = useWorkshop();
  const [items, setItems] = useState(() => proposeWork(lines, w.data.categories));
  const set = (key: string, patch: Partial<WorkItem>) => setItems((old) => old.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const others = lines.filter((l) => l.type !== "travail");
  const chosen = items.filter((x) => x.on);
  const fresh = chosen.filter((x) => !x.task_id).length;
  const todo = lines.filter((l) => l.type === "travail" && !l.task_id);

  async function submit() {
    try {
      await w.run(() => supabase.rpc("plan_quote_work", { p_case: c.id, p_items: workPayload(items) as never }), null, fresh > 1 ? "Interventions créées" : fresh ? "Intervention créée" : "Travaux rattachés");
    } catch { /* erreur déjà affichée */ }
  }

  return (
    <section className="section-card dos-work">
      <div className="section-row"><h2><Hammer size={18} /> Travaux du devis à répartir</h2><span className="badge neutral">{todo.length} ligne{todo.length > 1 ? "s" : ""}</span></div>
      {!lead ? (
        <><p className="form-hint">Le chef d’atelier ou l’administrateur confirme ces interventions.</p><ul className="dos-lines">{todo.map((l) => <li key={`${l.quote_id}-${l.line}`}><div><b>{l.label}</b><span>{l.minutes ? durationLabel(l.minutes) : `${l.qty} unité(s)`}</span></div></li>)}</ul></>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <p className="form-hint">Vérifiez, regroupez ou modifiez, puis confirmez. Le technicien peut être choisi plus tard.</p>
          {items.map((x, i) => <Item key={x.key} x={x} items={items} before={items.slice(0, i)} tasks={tasks} set={(patch) => set(x.key, patch)} merge={(into) => setItems((old) => mergeWork(old, x.key, into))} split={() => setItems((old) => splitWork(old, x.key, w.data.categories))} />)}
          {others.length > 0 && <details className="pil-more"><summary>Pièces et fournitures du devis ({others.length})</summary><ul className="dos-lines">{others.map((l) => <li key={`${l.quote_id}-${l.line}`}><div><b>{l.label}</b><span>{l.type === "piece" ? "Pièce" : "Fourniture ou autre"} · quantité {l.qty}</span></div></li>)}</ul></details>}
          <button className="button primary" disabled={w.busy || !chosen.length}>{fresh ? `Créer ${fresh > 1 ? `les ${fresh} interventions` : "l’intervention"}` : "Rattacher les travaux"}</button>
        </form>
      )}
    </section>
  );
}

function Item({ x, items, before, tasks, set, merge, split }: { x: WorkItem; items: WorkItem[]; before: WorkItem[]; tasks: Task[]; set: (patch: Partial<WorkItem>) => void; merge: (into: string) => void; split: () => void }) {
  const w = useWorkshop();
  const today = dayKey(new Date());
  const best = suggestPeople({ category: x.category, planned_start: null }, w.data, today)
    .filter((s) => s.match && !s.absent && s.person.assignable !== false)
    .map((s) => ({ ...s.person, load: workload(s.person.id, presentTasks(w.data)).minutes }))
    .sort((a, b) => a.load - b.load)[0];
  const skill = skillFor(x.category);
  const pending = x.lines.some((l) => l.accepted === false);
  // Des travaux non acceptés ne rejoignent pas une intervention déjà autorisée : elle serait arrêtée.
  const open = tasks.filter((t) => isOpen(t) && (!pending || t.needs_quote));
  const earlier = before.filter((y) => y.on && !y.task_id);
  return (
    <fieldset className={`dos-item ${x.on ? "" : "off"}`}>
      <label className="dos-item-head"><input type="checkbox" checked={x.on} onChange={(e) => set({ on: e.target.checked })} /><span><b>{x.lines.map((l) => l.label).join(" + ")}</b><small>{x.lines[0]!.number}{pending ? " · devis complémentaire non accepté : à préparer, sans commencer" : ""}</small></span></label>
      {x.on && <>
        {open.length > 0 && <label className="form-field"><span>Enregistrer dans</span><select value={x.task_id} onChange={(e) => set({ task_id: e.target.value })}><option value="">Une nouvelle intervention</option>{open.map((t) => <option key={t.id} value={t.id}>Déjà prévu : {t.title}</option>)}</select></label>}
        {!x.task_id && <>
          <div className="dos-item-grid">
            <label className="form-field"><span>Intitulé</span><input required maxLength={200} value={x.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <label className="form-field"><span>Catégorie</span><select value={x.category} onChange={(e) => set({ category: e.target.value })}>{w.data.categories.map((n) => <option key={n}>{n}</option>)}</select></label>
            <div className="form-field"><span>Durée estimée</span><div className="pil-duration">
              <input type="number" inputMode="numeric" min={0} max={100} aria-label="Heures estimées" value={Math.floor(x.minutes / 60)} onChange={(e) => set({ minutes: (Number(e.target.value) || 0) * 60 + (x.minutes % 60) })} /> h
              <input type="number" inputMode="numeric" min={0} max={59} step={5} aria-label="Minutes estimées" value={x.minutes % 60} onChange={(e) => set({ minutes: Math.floor(x.minutes / 60) * 60 + (Number(e.target.value) || 0) })} /> min</div></div>
            <label className="form-field"><span>Technicien principal</span><select value={x.assignee_id} onChange={(e) => set({ assignee_id: e.target.value, ...(e.target.value ? {} : { member_ids: [] }) })}><option value="">À affecter plus tard</option><PersonOptions task={{ category: x.category, planned_start: null }} /></select></label>
          </div>
          {best && !x.assignee_id && <button type="button" className="text-button" onClick={() => set({ assignee_id: best.id })}><UserPlus size={14} /> Choisir {best.display_name}{skill ? ` · ${skillLabels[skill]?.toLowerCase()}` : ""} · {best.load ? `${durationLabel(best.load)} déjà prévues` : "disponible"}</button>}
          <details className="pil-more"><summary>Regrouper, ordre des travaux et renforts{x.after && earlier.some((y) => y.key === x.after) ? ` · après « ${earlier.find((y) => y.key === x.after)!.title} »` : ""}</summary>
            <div className="form-grid">
              {items.length > 1 && <label className="form-field"><span>Regrouper avec</span><select value="" onChange={(e) => e.target.value && merge(e.target.value)}><option value="">Garder séparée</option>{items.filter((y) => y.key !== x.key && !y.task_id && y.lines.some((l) => l.accepted === false) === pending).map((y) => <option key={y.key} value={y.key}>{y.title}</option>)}</select></label>}
              {earlier.length > 0 && <label className="form-field"><span>À faire après</span><select value={earlier.some((y) => y.key === x.after) ? x.after : ""} onChange={(e) => set({ after: e.target.value })}><option value="">Sans attendre</option>{earlier.map((y) => <option key={y.key} value={y.key}>{y.title}</option>)}</select></label>}
            </div>
            {x.lines.length > 1 && <button type="button" className="text-button" onClick={split}>Séparer les {x.lines.length} lignes</button>}
            {x.assignee_id ? <PeoplePicker label="Collaborateurs supplémentaires" people={assignablePeople(w.data.people).filter((p) => p.id !== x.assignee_id)} value={x.member_ids} onChange={(ids) => set({ member_ids: ids })} /> : <p className="form-hint">Choisissez un technicien principal pour ajouter des renforts.</p>}
          </details>
        </>}
      </>}
    </fieldset>
  );
}
