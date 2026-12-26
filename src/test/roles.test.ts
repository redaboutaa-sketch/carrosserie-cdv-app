import { describe, expect, it } from "vitest";
import { allRoles, filterStaff, grantableRoles, isAdmin, isBilling, isLead, isOffice, isSupervisor, isTechnician, isWorker, type StaffAccount } from "@/lib/roles";
import { assignablePeople } from "@/lib/workshop";

const who = (check: (r: (typeof allRoles)[number]) => boolean) => allRoles.filter(check).sort();

describe("rôles et droits d’affichage", () => {
  it("correspond à la matrice des rôles", () => {
    expect(who(isAdmin)).toEqual(["responsable", "super_admin"]);
    expect(who(isOffice)).toEqual(["accueil", "administratif", "responsable", "super_admin"]);
    expect(who(isBilling)).toEqual(["administratif", "responsable", "super_admin"]);
    expect(who(isWorker)).toEqual(["carrossier", "chef_atelier", "peintre", "technicien"]);
    expect(who(isLead)).toEqual(["chef_atelier", "responsable", "super_admin"]);
    expect(who(isSupervisor)).toEqual(["accueil", "administratif", "chef_atelier", "responsable", "super_admin"]);
    expect(who(isTechnician)).toEqual(["carrossier", "peintre", "technicien"]);
    for (const check of [isAdmin, isOffice, isLead, isSupervisor, isTechnician]) expect(check(null)).toBe(false);
  });

  it("un administrateur n’attribue que les rôles opérationnels", () => {
    expect(grantableRoles("super_admin")).toEqual(allRoles);
    expect(grantableRoles("responsable")).toEqual(["accueil", "administratif", "chef_atelier", "technicien", "carrossier", "peintre"]);
    for (const role of ["accueil", "administratif", "chef_atelier", "technicien", "carrossier", "peintre", null] as const) expect(grantableRoles(role)).toEqual([]);
  });

  it("recherche sans tenir compte des accents et filtre par rôle et statut", () => {
    const base = { created_at: "", last_sign_in_at: null, invited_at: null, manageable: true };
    const rows: StaffAccount[] = [
      { ...base, id: "1", display_name: "Hélène Fictive", email: "h@example.test", role: "accueil", status: "actif" },
      { ...base, id: "2", display_name: "Paul Essai", email: "p@example.test", role: "peintre", status: "desactive" },
      { ...base, id: "3", display_name: "Sans Rôle", email: "s@example.test", role: null, status: "invitation" },
    ];
    const ids = (f: Parameters<typeof filterStaff>[1]) => filterStaff(rows, f).map((r) => r.id);
    expect(ids({})).toEqual(["1", "2", "3"]);
    expect(ids({ q: "helene" })).toEqual(["1"]);
    expect(ids({ q: "example essai" })).toEqual(["2"]);
    expect(ids({ role: "aucun" })).toEqual(["3"]);
    expect(ids({ role: "peintre", status: "actif" })).toEqual([]);
  });

  it("ne propose à l’affectation que les techniciens actifs, sans perdre la personne déjà affectée", () => {
    const people = [{ id: "a", display_name: "A", assignable: true }, { id: "b", display_name: "B", assignable: false }];
    expect(assignablePeople(people).map((p) => p.id)).toEqual(["a"]);
    expect(assignablePeople(people, "b").map((p) => p.id)).toEqual(["a", "b"]);
  });
});
