import { isAdmin } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { useWorkshop } from "./workshop-provider";

export function PlanningSettingsForm() {
  const w = useWorkshop();
  const s = w.data.planning;
  const canEdit = DEMO_BUILD || isAdmin(w.role);
  const [form, setForm] = useState({
    opening_start: s.opening_start,
    opening_end: s.opening_end,
    break_start: s.break_start ?? "",
    break_end: s.break_end ?? "",
    workstations: s.workstations.join("\n"),
  });
  useEffect(
    () =>
      setForm({
        opening_start: s.opening_start,
        opening_end: s.opening_end,
        break_start: s.break_start ?? "",
        break_end: s.break_end ?? "",
        workstations: s.workstations.join("\n"),
      }),
    [s],
  );
  const field = (key: keyof typeof form, label: string) => (
    <label className="form-field">
      <span>{label}</span>
      <input type="time" step={900} value={form[key]} disabled={!canEdit} required={key.startsWith("opening")} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
    </label>
  );
  return (
    <section className="section-card">
      <div className="section-row">
        <h2><Clock size={18} /> Horaires et postes de travail</h2>
        {!canEdit && <span className="badge">Modification réservée au responsable</span>}
      </div>
      <p>L’atelier est ouvert du lundi au vendredi. Ces horaires définissent la grille du planning et le taux d’occupation des salariés.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void w.action("planning_settings", null, form).catch(() => undefined);
        }}
      >
        <div className="form-grid">
          {field("opening_start", "Ouverture")}
          {field("opening_end", "Fermeture")}
          {field("break_start", "Début de la pause (facultatif)")}
          {field("break_end", "Fin de la pause (facultatif)")}
        </div>
        <label className="form-field">
          <span>Postes de travail et ponts élévateurs · un par ligne</span>
          <textarea rows={6} value={form.workstations} disabled={!canEdit} placeholder="Saisissez le nom de chaque poste ou pont de votre atelier" onChange={(e) => setForm((f) => ({ ...f, workstations: e.target.value }))} />
        </label>
        {canEdit && <button className="button primary" disabled={w.busy}>Enregistrer les horaires et les postes</button>}
      </form>
    </section>
  );
}
