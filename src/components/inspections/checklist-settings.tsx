import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/workshop-dialogs";
import { supabase } from "@/lib/supabase";
import { phaseLabels, scopeLabels, type ChecklistItem, type Phase, type Scope } from "@/lib/inspections";
import type { Json } from "@/integrations/supabase/types";

export function ChecklistSettings({ items, close }: { items: ChecklistItem[]; close: () => void }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState(() =>
    items.map(({ id, label, scope, phase }) => ({ id, label, scope, phase, key: id })),
  );
  const [busy, setBusy] = useState(false);
  const set = (key: string, patch: { label?: string; scope?: Scope; phase?: Phase }) =>
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setRows((r) => {
      const next = [...r];
      const [row] = next.splice(i, 1);
      next.splice(i + by, 0, row!);
      return next;
    });
  return (
    <Modal
      wide
      title="Points à contrôler"
      description="Choisissez pour chaque point s’il se vérifie au contrôle qualité ou à la restitution. Les fiches déjà signées gardent leurs intitulés d’origine."
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const { error } = await supabase.rpc("save_inspection_checklist", {
            p_items: rows.map(({ id, label, scope, phase }) => ({ id, label, scope, phase })) as unknown as Json,
          });
          setBusy(false);
          if (error) return void toast.error(error.message);
          await qc.invalidateQueries({ queryKey: ["inspection-checklist"] });
          toast.success("Checklist enregistrée");
          close();
        }}
      >
        <ul className="edl-settings">
          {rows.map((r, i) => (
            <li key={r.key}>
              <input
                aria-label={`Point ${i + 1}`}
                required
                minLength={3}
                maxLength={200}
                value={r.label}
                onChange={(e) => set(r.key, { label: e.target.value })}
              />
              <select
                aria-label={`Prestation du point ${i + 1}`}
                value={r.scope}
                onChange={(e) => set(r.key, { scope: e.target.value as Scope })}
              >
                {Object.entries(scopeLabels).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <select aria-label={`Moment du point ${i + 1}`} value={r.phase} onChange={(e) => set(r.key, { phase: e.target.value as Phase })}>
                {Object.entries(phaseLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <button
                type="button"
                className="icon-button"
                aria-label={`Monter le point ${i + 1}`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp size={18} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Descendre le point ${i + 1}`}
                disabled={i === rows.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={18} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Supprimer le point ${i + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows((x) => x.filter((v) => v.key !== r.key))}
              >
                <Trash2 size={18} />
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="button secondary dashed"
          disabled={rows.length >= 60}
          onClick={() =>
            setRows((r) => [...r, { id: "", label: "", scope: "toutes", phase: "controle", key: crypto.randomUUID() }])
          }
        >
          <Plus size={16} /> Ajouter un point
        </button>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={close}>
            Annuler
          </button>
          <button className="button primary" disabled={busy}>
            Enregistrer
          </button>
        </div>
      </form>
    </Modal>
  );
}
