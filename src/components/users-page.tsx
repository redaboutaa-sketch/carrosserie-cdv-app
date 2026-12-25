import { useState, type FormEvent } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Mail, Pencil, Search, ShieldCheck, UserCheck, UserPlus, UserX, Users } from "lucide-react";
import { toast } from "sonner";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { Field, Modal } from "@/components/workshop-dialogs";
import { DEMO_BUILD } from "@/lib/demo";
import {
  allRoles, auditLabels, filterStaff, grantableRoles, isAdmin, isTechnician, roleDescriptions, roleLabels, statusLabels,
  type AccountStatus, type StaffAccount,
} from "@/lib/roles";
import { skillLabels } from "@/lib/pilotage";
import { PersonLoad, Skills } from "@/components/pilotage/person-load";
import { supabase } from "@/lib/supabase";
import { createUser, inviteUser, resetUserPassword, updateUser } from "@/lib/users.functions";
import type { Role } from "@/lib/workshop";

const route = getRouteApi("/utilisateurs");
const when = (s: string | null) =>
  s ? new Date(s).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "Jamais";
const tone: Record<AccountStatus, string> = { actif: "success", invitation: "warning", desactive: "neutral" };

function RoleSelect({ roles, value }: { roles: Role[]; value: Role }) {
  const [role, setRole] = useState(value);
  return (
    <label className="form-field">
      <span>Rôle</span>
      <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
        {roles.map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}
      </select>
      <small>{roleDescriptions[role]}</small>
    </label>
  );
}

function SkillPicker({ value }: { value: string[] }) {
  return (
    <fieldset className="pil-checks users-skills">
      <legend>Spécialités</legend>
      {Object.entries(skillLabels).map(([k, label]) => <label key={k}><input type="checkbox" name="skills" value={k} defaultChecked={value.includes(k)} /> {label}</label>)}
      <small>Elles placent la personne en tête des listes d’affectation. Les droits dépendent du rôle, pas des spécialités.</small>
    </fieldset>
  );
}

export function UsersPage() {
  const w = useWorkshop();
  const qc = useQueryClient();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const create = useServerFn(createUser);
  const update = useServerFn(updateUser);
  const invite = useServerFn(inviteUser);
  const reset = useServerFn(resetUserPassword);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StaffAccount | null>(null);
  const roles = grantableRoles(w.role);

  const list = useQuery({
    queryKey: ["users", w.user?.id],
    enabled: !DEMO_BUILD && isAdmin(w.role),
    queryFn: async ({ signal }) => {
      const [staff, history] = await Promise.all([
        supabase.rpc("list_staff").abortSignal(signal),
        supabase.from("role_changes").select("*").order("created_at", { ascending: false }).limit(30).abortSignal(signal),
      ]);
      if (staff.error) throw staff.error;
      if (history.error) throw history.error;
      return { staff: staff.data as StaffAccount[], history: history.data };
    },
  });
  // Toute action recharge la liste, même en cas d'échec : l'écran montre toujours l'état réel.
  const run = useMutation({
    mutationFn: (job: () => Promise<string>) => job(),
    onSuccess: (message) => toast.success(message),
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’opération a échoué"),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["users"] });
      w.refresh();
    },
  });
  const rpc = async (call: PromiseLike<{ error: { message: string } | null }>, done: string) => {
    const { error } = await call;
    if (error) throw new Error(error.message);
    return done;
  };
  const go = (next: Partial<typeof search>) =>
    void navigate({ to: ".", replace: true, search: (prev) => ({ ...prev, ...next }) });

  const staff = list.data?.staff ?? [];
  const rows = filterStaff(staff, { q: search.q, role: search.role, status: search.statut });
  const nameOf = (id: string | null) =>
    id ? (staff.find((s) => s.id === id)?.display_name ?? "Ancien compte") : "Administration technique";
  const busy = run.isPending;
  const skillsOf = (id: string) => w.data.people.find((p) => p.id === id)?.skills ?? [];

  function toggle(a: StaffAccount) {
    const active = a.status === "desactive";
    if (!active && !window.confirm(`Désactiver le compte de ${a.display_name} ? Ses sessions seront fermées immédiatement. Son historique est conservé.`)) return;
    run.mutate(() => rpc(supabase.rpc("set_staff_active", { p_user: a.id, p_active: active }), active ? "Compte réactivé" : "Compte désactivé, sessions fermées"));
  }
  function submitNew(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const skills = f.getAll("skills").map(String);
    run.mutate(
      async () => {
        const made = await create({ data: { name: String(f.get("name")), email: String(f.get("email")), role: f.get("role") as Role, invite: f.get("invite") === "on" } });
        if (made.userId && skills.length) await rpc(supabase.rpc("save_staff_skills", { p_user: made.userId, p_skills: skills }), "");
        return made.message;
      },
      { onSuccess: () => setAdding(false) },
    );
  }
  function submitEdit(e: FormEvent<HTMLFormElement>, a: StaffAccount) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const role = f.get("role") as Role;
    const name = String(f.get("name")).trim();
    const email = String(f.get("email")).trim().toLowerCase();
    const skills = f.getAll("skills").map(String);
    run.mutate(
      async () => {
        let message = "Compte modifié";
        if (role !== a.role) await rpc(supabase.rpc("set_staff_role", { p_user: a.id, p_role: role }), "");
        await rpc(supabase.rpc("save_staff_skills", { p_user: a.id, p_skills: skills }), "");
        if (name !== a.display_name || email !== a.email.toLowerCase())
          message = (await update({ data: { userId: a.id, name, email } })).message;
        return message;
      },
      { onSuccess: () => setEditing(null) },
    );
  }

  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ADMINISTRATION</div>
          <h1>Utilisateurs</h1>
          <p>Créez les comptes de votre équipe, attribuez les rôles et envoyez les invitations.</p>
        </div>
        <button className="button primary" disabled={!roles.length} onClick={() => setAdding(true)}>
          <UserPlus size={17} /> Ajouter un utilisateur
        </button>
      </div>
      {DEMO_BUILD && <p className="form-hint">La gestion des comptes n’est pas disponible en démonstration.</p>}
      <section className="vehicles-panel users-panel">
        <div className="table-toolbar">
          <label className="search-box">
            <Search size={15} />
            <input aria-label="Rechercher un utilisateur" placeholder="Nom ou adresse e-mail…" value={search.q ?? ""} onChange={(e) => go({ q: e.target.value || undefined })} />
          </label>
          <div className="filter-controls">
            <label className="filter-select">
              <select aria-label="Filtrer par rôle" value={search.role ?? ""} onChange={(e) => go({ role: e.target.value || undefined })}>
                <option value="">Tous les rôles</option>
                {allRoles.map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}
                <option value="aucun">Aucun rôle</option>
              </select>
            </label>
            <label className="filter-select">
              <select aria-label="Filtrer par statut" value={search.statut ?? ""} onChange={(e) => go({ statut: e.target.value || undefined })}>
                <option value="">Tous les statuts</option>
                {Object.entries(statusLabels).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>
        {list.isError ? (
          <div className="empty-state">
            <ShieldCheck size={30} />
            <h2>Chargement impossible</h2>
            <button className="button secondary" onClick={() => void list.refetch()}>Réessayer</button>
          </div>
        ) : list.isLoading ? (
          <div className="empty-small">Chargement des utilisateurs…</div>
        ) : (
          <ul className="users-list">
            {rows.map((a) => (
              <li key={a.id} className={a.status === "desactive" ? "disabled" : ""}>
                <div className="users-identity">
                  <b>{a.display_name || "Sans nom"}{a.id === w.user?.id && " (vous)"}</b>
                  <span>{a.email}</span>
                </div>
                <div className="users-state">
                  <span className="badge active">{a.role ? roleLabels[a.role] : "Aucun rôle"}</span>
                  <span className={`badge ${tone[a.status]}`}>{statusLabels[a.status]}</span>
                </div>
                <div className="users-dates">
                  <span>Dernière connexion : {when(a.last_sign_in_at)}</span>
                  <span>Compte créé le {when(a.created_at)}</span>
                </div>
                {!DEMO_BUILD && a.role && a.status !== "desactive" && (
                  <div className="users-work"><Skills list={skillsOf(a.id)} />{(isTechnician(a.role) || w.data.cases.some((c) => !c.returned_at && c.manager_id === a.id)) && <PersonLoad id={a.id} />}</div>
                )}
                <div className="users-actions">
                  {a.manageable ? (
                    <>
                      <button className="button secondary small" disabled={busy} onClick={() => setEditing(a)}><Pencil size={13} /> Modifier</button>
                      {a.status === "invitation" && a.role && (
                        <button className="button secondary small" disabled={busy} onClick={() => run.mutate(async () => (await invite({ data: { userId: a.id } })).message)}>
                          <Mail size={13} /> {a.invited_at ? "Renvoyer l’invitation" : "Envoyer l’invitation"}
                        </button>
                      )}
                      {a.status === "actif" && (
                        <button className="button secondary small" disabled={busy} onClick={() => run.mutate(async () => (await reset({ data: { userId: a.id } })).message)}>
                          <KeyRound size={13} /> Réinitialiser le mot de passe
                        </button>
                      )}
                      {a.role && (
                        <button className="button secondary small" disabled={busy} onClick={() => toggle(a)}>
                          {a.status === "desactive" ? <><UserCheck size={13} /> Réactiver</> : <><UserX size={13} /> Désactiver</>}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="muted">{a.id === w.user?.id ? "Votre compte" : "Géré par un Super Admin"}</span>
                  )}
                </div>
              </li>
            ))}
            {!rows.length && <li className="empty-small">Aucun utilisateur ne correspond à cette recherche.</li>}
          </ul>
        )}
      </section>
      <section className="section-card">
        <h2><Users size={17} /> Rôles disponibles</h2>
        <dl className="users-roles">
          {allRoles.map((r) => <div key={r}><dt>{roleLabels[r]}</dt><dd>{roleDescriptions[r]}</dd></div>)}
        </dl>
      </section>
      {(list.data?.history.length ?? 0) > 0 && (
        <section className="section-card">
          <h2>Journal des comptes</h2>
          <div className="table-scroll">
            <table className="rates-table">
              <thead><tr><th>Date</th><th>Compte</th><th>Action</th><th>Par</th></tr></thead>
              <tbody>
                {list.data?.history.map((h) => {
                  const label = (r: string) => roleLabels[r as Role] ?? r;
                  const detail = h.action === "role" ? `${label(h.old_role)} → ${label(h.new_role)}` : h.action === "creation" ? label(h.new_role) : h.action === "specialites" ? h.note.split(", ").map((k) => skillLabels[k] ?? k).join(", ") || "aucune" : h.note;
                  return (
                    <tr key={h.id}>
                      <td>{when(h.created_at)}</td>
                      <td>{nameOf(h.user_id)}</td>
                      <td>{auditLabels[h.action] ?? h.action}{detail && ` · ${detail}`}</td>
                      <td>{nameOf(h.actor_id)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {adding && (
        <Modal title="Ajouter un utilisateur" description="Aucun mot de passe à communiquer : la personne choisit le sien grâce au lien reçu par e-mail." close={() => setAdding(false)}>
          <form onSubmit={submitNew}>
            <Field label="Prénom et nom" name="name" required />
            <Field label="Adresse e-mail" name="email" type="email" required />
            <RoleSelect roles={roles} value="technicien" />
            <SkillPicker value={[]} />
            <label className="plan-check"><input type="checkbox" name="invite" defaultChecked /> Envoyer l’invitation par e-mail maintenant</label>
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={() => setAdding(false)}>Annuler</button>
              <button className="button primary" disabled={busy}>{busy ? "Création…" : "Créer le compte"}</button>
            </div>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal title="Modifier l’utilisateur" description="Le changement de rôle s’applique immédiatement et est inscrit au journal." close={() => setEditing(null)}>
          <form onSubmit={(e) => submitEdit(e, editing)}>
            <Field label="Prénom et nom" name="name" required value={editing.display_name} />
            <Field label="Adresse e-mail" name="email" type="email" required value={editing.email} />
            <RoleSelect roles={roles} value={editing.role ?? "technicien"} />
            <SkillPicker value={skillsOf(editing.id)} />
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={() => setEditing(null)}>Annuler</button>
              <button className="button primary" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </form>
        </Modal>
      )}
    </WorkshopShell>
  );
}
