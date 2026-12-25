import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin } from "@/lib/roles";
import { useWorkshop } from "@/components/workshop-provider";

type Row = { id: string; name: string; key: string };

export function CategoriesSettings() {
  const w = useWorkshop();
  const qc = useQueryClient();
  const admin = !DEMO_BUILD && isAdmin(w.role);
  const q = useQuery({
    queryKey: ["task-categories"],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const { data, error } = await supabase.from("task_categories").select("id,name").eq("active", true).order("position");
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => setRows((q.data ?? []).map((r) => ({ ...r, key: r.id }))), [q.data]);
  const move = (i: number, by: number) =>
    setRows((r) => {
      const next = [...r];
      const [row] = next.splice(i, 1);
      next.splice(i + by, 0, row!);
      return next;
    });
  if (DEMO_BUILD) return <section className="section-card"><h2>Catégories d’intervention</h2><p>Modifiables dans l’application réelle.</p></section>;
  return (
    <section className="section-card edl">
      <div className="section-row">
        <h2>Catégories d’intervention</h2>
        {!admin && <span className="badge">Modification réservée à l’administrateur</span>}
      </div>
      <p>Renommer une catégorie met à jour les interventions existantes. Une catégorie retirée n’est plus proposée, mais reste affichée sur les interventions qui l’utilisent.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await w
            .run(() => supabase.rpc("save_task_categories", { p_items: rows.map(({ id, name }) => ({ id, name })) }), null, "Catégories enregistrées")
            .then(() => qc.invalidateQueries({ queryKey: ["task-categories"] }))
            .catch(() => undefined);
        }}
      >
        <ul className="edl-settings pil-categories">
          {rows.map((r, i) => (
            <li key={r.key}>
              <input aria-label={`Catégorie ${i + 1}`} required minLength={2} maxLength={60} disabled={!admin} value={r.name} onChange={(e) => setRows((x) => x.map((v) => (v.key === r.key ? { ...v, name: e.target.value } : v)))} />
              {admin && (
                <>
                  <button type="button" className="icon-button" aria-label={`Monter ${r.name}`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={18} /></button>
                  <button type="button" className="icon-button" aria-label={`Descendre ${r.name}`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={18} /></button>
                  <button type="button" className="icon-button" aria-label={`Retirer ${r.name}`} disabled={rows.length === 1} onClick={() => setRows((x) => x.filter((v) => v.key !== r.key))}><Trash2 size={18} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
        {admin && (
          <div className="modal-actions">
            <button type="button" className="button secondary" disabled={rows.length >= 40} onClick={() => setRows((r) => [...r, { id: "", name: "", key: crypto.randomUUID() }])}><Plus size={16} /> Ajouter une catégorie</button>
            <button className="button primary" disabled={w.busy || !rows.length}>Enregistrer</button>
          </div>
        )}
      </form>
    </section>
  );
}
