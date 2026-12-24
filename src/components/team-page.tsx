import { DEMO_BUILD } from "@/lib/demo";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, ShieldCheck, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { supabase } from "@/lib/supabase";
import type { Role } from "@/lib/workshop";
import { roleChangeRefusal, roleLabels } from "@/lib/team";

const when = (s: string) => new Date(s).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const CONFIRM = "TRANSMETTRE";

export function TeamPage() {
  const w = useWorkshop(),
    qc = useQueryClient();
  const [pending, setPending] = useState(false);
  const [target, setTarget] = useState("");
  const [keep, setKeep] = useState(true);
  const [typed, setTyped] = useState("");
  const admin = !DEMO_BUILD && w.role === "responsable";
  const team = useQuery({
    queryKey: ["team", w.user?.id],
    enabled: !DEMO_BUILD && !!w.user && !!w.role,
    queryFn: async ({ signal }) => {
      const [roles, settings, history] = await Promise.all([
        supabase.from("user_roles").select("user_id,role").limit(200).abortSignal(signal),
        supabase.from("admin_settings").select("primary_admin_id").eq("id", 1).abortSignal(signal).maybeSingle(),
        supabase.from("role_changes").select("*").order("created_at", { ascending: false }).limit(20).abortSignal(signal),
      ]);
      if (roles.error) throw roles.error;
      if (settings.error) throw settings.error;
      if (history.error) throw history.error;
      return {
        roles: Object.fromEntries(roles.data.map((r) => [r.user_id, r.role as Role])) as Record<string, Role>,
        primary: settings.data?.primary_admin_id ?? null,
        history: history.data,
      };
    },
  });
  const roles = team.data?.roles ?? {};
  const primary = team.data?.primary ?? null;
  const me = w.user?.id ?? "";
  const isPrimary = admin && (primary === null || primary === me);
  const nameOf = (id: string | null) => w.data.people.find((p) => p.id === id)?.display_name ?? "Collaborateur";
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["team"] });
    await qc.invalidateQueries({ queryKey: ["role"] });
    w.refresh();
  };
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">UN ATELIER, UNE ÉQUIPE</div>
          <h1>Équipe</h1>
          <p>Des comptes individuels pour un suivi clair et sécurisé.</p>
        </div>
        <span className="badge active">
          <Users size={14} />
          {w.data.people.length} collaborateurs
        </span>
      </div>
      <div className="alert-box" style={{ marginTop: 25 }}>
        <ShieldCheck size={20} />
        <div>
          <b>Chaque rôle a son périmètre</b>
          <p>
            Accueil : dossiers et restitution, consultation des devis et factures. Mécanicien ou carrossier : uniquement ses interventions, sur un écran simplifié. Responsable : administrateur
            de l’atelier, seul à créer les devis, les factures, les prix et les règlements.
          </p>
        </div>
      </div>
      {DEMO_BUILD && <p className="form-hint">Ces collaborateurs sont fictifs. Connectez-vous pour consulter votre équipe réelle.</p>}
      {team.isError && <p className="warning-text">Les rôles n’ont pas pu être chargés.</p>}
      <div className="people-grid">
        {w.data.people.map((p) => {
          const role = roles[p.id] ?? null;
          const refusal = admin ? roleChangeRefusal({ actor: me, actorRole: "responsable", target: p.id, targetRole: role, next: "accueil", primary }) : "";
          return (
            <section className="person-card" key={p.id}>
              <span className="avatar">
                {p.display_name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <h2>{p.display_name}</h2>
              <p>{w.data.tasks.filter((t) => t.assignee_id === p.id && t.status !== "Terminée").length} interventions en cours</p>
              {DEMO_BUILD ? (
                <span className="badge neutral">Profil de démonstration</span>
              ) : (
                <>
                  {admin && <span className={`badge ${role ? "active" : "neutral"}`}>{role ? roleLabels[role] : "Aucun rôle attribué"}</span>}
                  {p.id === primary && (
                    <span className="badge active" style={{ marginLeft: 6 }}>
                      <KeyRound size={12} /> Administrateur principal
                    </span>
                  )}
                  {p.id === me && <p style={{ marginTop: 12 }}>Votre profil</p>}
                  {admin && p.id !== me && !refusal && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setPending(true);
                        const next = new FormData(e.currentTarget).get("role") as Role;
                        const { error } = await supabase.rpc("set_staff_role", { p_user: p.id, p_role: next });
                        if (error) toast.error(error.message);
                        else {
                          toast.success("Rôle attribué");
                          await refresh();
                        }
                        setPending(false);
                      }}
                    >
                      <label className="form-field">
                        <span>Attribuer un rôle</span>
                        <select name="role" defaultValue={role && role !== "responsable" ? role : "technicien"}>
                          <option value="technicien">{roleLabels.technicien}</option>
                          <option value="accueil">{roleLabels.accueil}</option>
                          {isPrimary && <option value="responsable">{roleLabels.responsable}</option>}
                        </select>
                      </label>
                      <button className="button secondary small" disabled={pending}>
                        Enregistrer le rôle
                      </button>
                    </form>
                  )}
                  {admin && p.id !== me && refusal && <p className="form-hint">{refusal}.</p>}
                </>
              )}
            </section>
          );
        })}
      </div>
      {admin && (
        <section className="section-card">
          <h2>Ajouter un collaborateur</h2>
          <p>
            Le collaborateur crée son compte depuis « Se connecter », puis confirme son adresse e-mail. Son profil apparaît ici : attribuez-lui ensuite son rôle. Aucun accès aux dossiers n’est
            accordé par défaut.
          </p>
        </section>
      )}
      {admin && (
        <section className="section-card">
          <h2>Changer d’administrateur</h2>
          {isPrimary ? (
            <form
              className="team-transfer"
              onSubmit={async (e) => {
                e.preventDefault();
                setPending(true);
                const { error } = await supabase.rpc("transfer_admin", { p_user: target, p_keep: keep });
                if (error) toast.error(error.message);
                else {
                  toast.success(`Administration transmise à ${nameOf(target)}`);
                  setTarget("");
                  setTyped("");
                  await refresh();
                }
                setPending(false);
              }}
            >
              <p>
                Le nouvel administrateur reçoit tous les droits avant que les vôtres ne changent : l’atelier n’est jamais sans administrateur. Son adresse e-mail doit être confirmée. L’opération
                est inscrite dans l’historique ci-dessous.
              </p>
              <label className="form-field">
                <span>Nouvel administrateur principal</span>
                <select value={target} onChange={(e) => setTarget(e.target.value)} required>
                  <option value="">Choisir un collaborateur</option>
                  {w.data.people
                    .filter((p) => p.id !== me)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.display_name}
                        {roles[p.id] ? ` · ${roleLabels[roles[p.id]!]}` : " · aucun rôle"}
                      </option>
                    ))}
                </select>
              </label>
              <label className="check">
                <input type="radio" name="keep" checked={keep} onChange={() => setKeep(true)} />
                <span>Je garde mon accès Responsable (recommandé le temps de vérifier que le nouvel administrateur se connecte bien).</span>
              </label>
              <label className="check">
                <input type="radio" name="keep" checked={!keep} onChange={() => setKeep(false)} />
                <span>Je deviens Accueil : je ne pourrai plus créer de devis, de factures ni gérer les rôles.</span>
              </label>
              <label className="form-field">
                <span>Pour confirmer, saisissez {CONFIRM}</span>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
              <button className="button primary small" disabled={pending || !target || typed.trim() !== CONFIRM}>
                Transmettre l’administration
              </button>
            </form>
          ) : (
            <p>Seul l’administrateur principal ({nameOf(primary)}) peut transmettre l’administration ou donner le rôle Responsable.</p>
          )}
        </section>
      )}
      {admin && (team.data?.history.length ?? 0) > 0 && (
        <section className="section-card">
          <h2>Historique des rôles</h2>
          <table className="rates-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Collaborateur</th>
                <th>Changement</th>
                <th>Par</th>
              </tr>
            </thead>
            <tbody>
              {team.data?.history.map((h) => (
                <tr key={h.id}>
                  <td>{when(h.created_at)}</td>
                  <td>{nameOf(h.user_id)}</td>
                  <td>
                    {h.old_role ? (roleLabels[h.old_role as Role] ?? h.old_role) : "Aucun rôle"} → {roleLabels[h.new_role as Role] ?? h.new_role}
                    {h.note ? ` · ${h.note}` : ""}
                  </td>
                  <td>{nameOf(h.actor_id)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </WorkshopShell>
  );
}
