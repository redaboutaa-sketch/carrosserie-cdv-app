import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Undo2, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isLead, isSupervisor } from "@/lib/roles";
import { useWorkshop } from "@/components/workshop-provider";
import { PriorityBadge, dateLabel } from "@/components/workshop-shared";
import { activePeople, priorities, priorityLabels, type Case, type Priority } from "@/lib/workshop";
import { isOpen } from "@/lib/pilotage";
import { PeoplePicker, useNames } from "./people";
import { ReasonDialog } from "./reason-dialog";
import { usePilotage } from "./use-pilotage";

const partLabels: Record<string, string> = { responsable: "Responsable", equipe: "Équipe du véhicule", principal: "Technicien principal", renfort: "Renfort" };

function History({ caseId }: { caseId: string }) {
  const name = useNames();
  const q = useQuery({
    queryKey: ["assignment-log", caseId],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const { data, error } = await supabase.from("assignment_log").select("*").eq("case_id", caseId).order("id", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return data;
    },
  });
  return (
    <details className="pil-more">
      <summary>Historique des affectations</summary>
      {q.data?.map((l) => (
        <p key={l.id} className="pil-period">
          {new Date(l.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · {l.added ? "Ajout" : "Retrait"} · <b>{name(l.person_id)}</b> · {partLabels[l.part]}
          {l.task_title ? ` · ${l.task_title}` : ""}{l.actor_id ? ` · par ${name(l.actor_id)}` : ""}
        </p>
      ))}
      {!q.data?.length && <p className="form-hint">{q.isError ? "L’historique n’a pas pu être chargé." : "Aucune affectation enregistrée."}</p>}
    </details>
  );
}

/** Responsable, équipe, priorité et restitution prévue du véhicule. */
export function CaseFollowup({ c }: { c: Case }) {
  const w = useWorkshop();
  const name = useNames();
  const { followup } = usePilotage();
  const lead = DEMO_BUILD || isLead(w.role);
  const editable = !c.returned_at && (DEMO_BUILD || isSupervisor(w.role));
  const [team, setTeam] = useState<string[] | null>(null);
  const members = c.member_ids ?? [];
  const people = activePeople(w.data.people);
  return (
    <section className="pil-followup" aria-label="Suivi du véhicule">
      {editable ? (
        <div className="form-grid">
          <label className="form-field">
            <span>Responsable du dossier</span>
            <select value={c.manager_id ?? ""} disabled={!lead || w.busy} onChange={(e) => void followup(c.id, { manager_id: e.target.value })}>
              <option value="">Aucun responsable</option>
              {w.data.people.filter((p) => p.active !== false || p.id === c.manager_id).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>Priorité du véhicule</span>
            <select value={c.priority ?? "normale"} disabled={w.busy} onChange={(e) => void followup(c.id, { priority: e.target.value as Priority })}>
              {priorities.map((p) => <option key={p} value={p}>{priorityLabels[p]}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>Restitution prévue</span>
            <input key={c.expected_return_date ?? ""} type="date" defaultValue={c.expected_return_date ?? ""} disabled={w.busy} onBlur={(e) => { if (e.target.value !== (c.expected_return_date ?? "")) void followup(c.id, { expected_return_date: e.target.value }); }} />
          </label>
        </div>
      ) : (
        <p className="detail-reason">
          Responsable : {c.manager_id ? name(c.manager_id) : "à désigner"}{c.expected_return_date ? ` · restitution prévue le ${dateLabel(c.expected_return_date)}` : ""} <PriorityBadge value={c.priority} />
        </p>
      )}
      <div className="pil-team">
        <Users size={16} />
        <span>{members.length ? members.map(name).join(", ") : "Aucun autre collaborateur affecté au véhicule"}</span>
        {editable && lead && <button className="text-button" onClick={() => setTeam(team ? null : members)}>{team ? "Fermer" : "Modifier l’équipe"}</button>}
      </div>
      {team && (
        <div className="task-edit">
          <PeoplePicker label="Équipe du véhicule" people={people.filter((p) => p.id !== c.manager_id)} value={team} onChange={setTeam} />
          <button className="button primary small" disabled={w.busy} onClick={async () => { if (await followup(c.id, { member_ids: team })) setTeam(null); }}>Enregistrer l’équipe</button>
        </div>
      )}
      <History caseId={c.id} />
    </section>
  );
}

/** Travaux ouverts ou contrôle manquant au moment de rendre le véhicule : alerte, et dérogation motivée pour l’administrateur. */
export function ReturnOverride({ c }: { c: Case }) {
  const w = useWorkshop();
  const name = useNames();
  const { authorizeReturn } = usePilotage();
  const [asking, setAsking] = useState(false);
  if (c.returned_at || !c.quote_validated_at || DEMO_BUILD) return null;
  const open = w.data.tasks.filter((t) => t.case_id === c.id && isOpen(t));
  const admin = isAdmin(w.role);
  if (c.return_override_at)
    return (
      <div className="alert-box pil-override">
        <AlertTriangle size={20} />
        <div>
          <b>Restitution autorisée par dérogation{open.length ? ` · ${open.length} intervention(s) encore ouverte(s)` : ""}</b>
          <p>{c.return_override_reason} · {name(c.return_override_by)}, le {new Date(c.return_override_at).toLocaleString("fr-FR")}</p>
        </div>
        {admin && <button type="button" className="button secondary small" disabled={w.busy} onClick={() => void authorizeReturn(c.id, "")}><Undo2 size={15} /> Annuler</button>}
      </div>
    );
  const ask = asking && (
    <ReasonDialog
      title="Autoriser une restitution sans les étapes habituelles"
      description="Travaux terminés, contrôle qualité ou état des lieux signé ne seront plus exigés. La dérogation est inscrite au dossier avec votre nom. Elle s’annule si une intervention est ajoutée."
      label="Motif de la dérogation"
      confirm="Autoriser la restitution"
      min={5}
      busy={w.busy}
      onConfirm={(reason) => authorizeReturn(c.id, reason)}
      close={() => setAsking(false)}
    />
  );
  if (!open.length && c.quality_checked_at)
    return admin ? <p><button type="button" className="text-button" onClick={() => setAsking(true)}>Rendre sans état des lieux signé (dérogation)</button>{ask}</p> : null;
  return (
    <div className="alert-box pil-override">
      <AlertTriangle size={20} />
      <div>
        <b>{open.length ? `Restitution bloquée : ${open.length} intervention(s) ouverte(s)` : "Restitution bloquée : contrôle qualité à valider"}</b>
        <p>{open.length ? open.map((t) => t.title).join(", ") : "Toutes les interventions sont terminées."}{admin ? "" : " · Seul l’administrateur peut autoriser une restitution anticipée."}</p>
      </div>
      {admin && <button type="button" className="button secondary small" onClick={() => setAsking(true)}>Autoriser quand même</button>}
      {ask}
    </div>
  );
}
