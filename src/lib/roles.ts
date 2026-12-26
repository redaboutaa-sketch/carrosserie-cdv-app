import type { Role } from "./workshop";

/**
 * Rôles et droits d'affichage. Les droits réels sont appliqués par la base (RLS et RPC, migration 0024) :
 * ces fonctions n'en sont que le reflet pour masquer ce qui serait refusé.
 */
export const roleLabels: Record<Role, string> = {
  super_admin: "Super Admin",
  responsable: "Administrateur",
  accueil: "Réceptionniste",
  administratif: "Administratif",
  chef_atelier: "Chef d’atelier",
  technicien: "Mécanicien",
  carrossier: "Carrossier",
  peintre: "Peintre",
};

export const roleDescriptions: Record<Role, string> = {
  super_admin: "Tous les droits, y compris la gestion des administrateurs.",
  responsable: "Gère l’atelier, les devis et factures, les tarifs et les comptes de l’équipe.",
  accueil: "Clients, véhicules, rendez-vous et restitutions ; consulte les devis et factures.",
  administratif: "Accueil, devis, factures et règlements ; sans la gestion des comptes ni la rentabilité.",
  chef_atelier: "Dossiers véhicules, planning, affectation et contrôle qualité ; peut aussi réaliser des interventions.",
  technicien: "Uniquement les interventions qui lui sont affectées.",
  carrossier: "Uniquement les interventions qui lui sont affectées.",
  peintre: "Uniquement les interventions qui lui sont affectées.",
};

export const allRoles = Object.keys(roleLabels) as Role[];
type MaybeRole = Role | null | undefined;
const among = (role: MaybeRole, ...list: Role[]) => !!role && list.includes(role);

export const isSuperAdmin = (role: MaybeRole) => role === "super_admin";
/** Administration : tarifs, rentabilité, comptes. */
export const isAdmin = (role: MaybeRole) => among(role, "responsable", "super_admin");
/** Devis, factures et règlements. */
export const isBilling = (role: MaybeRole) => isAdmin(role) || role === "administratif";
/** Accueil : clients, consultation des devis, achats de pièces. */
export const isOffice = (role: MaybeRole) => isBilling(role) || role === "accueil";
/** Encadrement : affectation et mise à jour de toutes les interventions. */
export const isLead = (role: MaybeRole) => isAdmin(role) || role === "chef_atelier";
/** Tous les dossiers et le planning. */
export const isSupervisor = (role: MaybeRole) => isOffice(role) || isLead(role);
export const isTechnician = (role: MaybeRole) => among(role, "technicien", "carrossier", "peintre");
/** Peut recevoir une intervention. */
export const isWorker = (role: MaybeRole) => isTechnician(role) || role === "chef_atelier";

/** Rôles que l'utilisateur connecté peut attribuer. */
export const grantableRoles = (role: MaybeRole): Role[] =>
  isSuperAdmin(role) ? allRoles : isAdmin(role) ? allRoles.filter((r) => !isAdmin(r)) : [];

export type AccountStatus = "actif" | "invitation" | "desactive";
export const statusLabels: Record<AccountStatus, string> = {
  actif: "Actif",
  invitation: "Invitation en attente",
  desactive: "Désactivé",
};

export type StaffAccount = {
  id: string;
  display_name: string;
  email: string;
  role: Role | null;
  status: AccountStatus;
  created_at: string;
  last_sign_in_at: string | null;
  invited_at: string | null;
  manageable: boolean;
};

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function filterStaff(rows: StaffAccount[], f: { q?: string | undefined; role?: string | undefined; status?: string | undefined }) {
  const words = plain(f.q ?? "").split(/\s+/).filter(Boolean);
  return rows.filter(
    (r) =>
      (!f.role || (r.role ?? "aucun") === f.role) &&
      (!f.status || r.status === f.status) &&
      words.every((word) => plain(`${r.display_name} ${r.email}`).includes(word)),
  );
}

export const auditLabels: Record<string, string> = {
  creation: "Compte créé",
  role: "Rôle modifié",
  identite: "Nom modifié",
  email: "Adresse e-mail modifiée",
  invitation: "Invitation envoyée",
  reinitialisation: "Réinitialisation du mot de passe envoyée",
  desactivation: "Compte désactivé",
  reactivation: "Compte réactivé",
  specialites: "Spécialités modifiées",
};
