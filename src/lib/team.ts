import type { Role } from "./workshop";

export const roleLabels: Record<Role, string> = {
  responsable: "Responsable (administrateur)",
  accueil: "Accueil",
  technicien: "Mécanicien / carrossier",
};

/**
 * Règles de changement de rôle, identiques à celles de Lovable Cloud (`set_staff_role`) :
 * renvoie la raison du refus, ou `null` si le changement est permis.
 */
export function roleChangeRefusal(p: { actor: string; actorRole: Role | null; target: string; targetRole: Role | null; next: Role; primary: string | null }): string | null {
  if (p.actorRole !== "responsable") return "Réservé au responsable";
  if (p.actor === p.target) return "Vous ne pouvez pas modifier votre propre rôle";
  if (p.target === p.primary) return "Le rôle de l’administrateur principal ne change que s’il transmet lui-même l’administration";
  if (p.primary && p.actor !== p.primary && (p.next === "responsable" || p.targetRole === "responsable"))
    return "Seul l’administrateur principal peut donner ou retirer le rôle Responsable";
  return null;
}

/**
 * Transmission de l’administration (`transfer_admin`) : le nouvel administrateur reçoit ses droits
 * avant tout retrait, de sorte que l’atelier garde toujours au moins un administrateur.
 */
export function transferAdmin(
  roles: Record<string, Role>,
  p: { actor: string; target: string; keep: boolean; primary: string | null; confirmed: boolean },
): { roles: Record<string, Role>; primary: string } {
  if (roles[p.actor] !== "responsable") throw Error("Réservé à l’administrateur");
  if (p.primary && p.primary !== p.actor) throw Error("Seul l’administrateur principal peut transmettre l’administration");
  if (!p.target || p.target === p.actor) throw Error("Choisissez un autre collaborateur");
  if (!p.confirmed) throw Error("Ce collaborateur doit d’abord confirmer son adresse e-mail");
  return { roles: { ...roles, [p.target]: "responsable", [p.actor]: p.keep ? "responsable" : "accueil" }, primary: p.target };
}
