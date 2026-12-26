import { skillFor, suggestPeople, taskProgress } from "@/lib/pilotage";
import { describe, expect, it } from "vitest";
import {
  assignmentWarnings,
  boardCounts,
  byPriority,
  demoFollowup,
  demoSaveTask,
  demoTaskAction,
  dependencyChoices,
  drift,
  isForToday,
  needsAssignee,
  taskState,
  waitingFor,
  workload,
} from "@/lib/pilotage";
import { conflicts, elapsedSeconds, isLate, occupancy, toIso } from "@/lib/planning";
import { scopesFor } from "@/lib/inspections";
import { caseStatus, defaultPlanning, makeDemo, taskDefaults, toCase, toTask, type Task } from "@/lib/workshop";

const monday = "2026-12-21";
const at = (day: string, minutes: number) => new Date(toIso(day, minutes)).getTime();
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, case_id: "c", title: id, description: "", category: "Peinture", assignee_id: "p1", status: "À faire", part: "", delivery_date: null, notes: "",
  planned_start: null, planned_minutes: 60, workstation: "", urgent: false, timer_started_at: null, worked_seconds: 0, ...taskDefaults, ...over,
});
const helper = (person_id: string, timer_started_at: string | null = null) => ({ person_id, timer_started_at });

describe("Pilotage de l’atelier", () => {
  it("déduit les sept états affichés", () => {
    expect(taskState(task("a", { assignee_id: null }))).toBe("À affecter");
    expect(taskState(task("a"))).toBe("À faire");
    expect(taskState(task("a", { status: "En cours de réparation", timer_started_at: "2026-12-21T08:00:00Z" }))).toBe("En cours");
    expect(taskState(task("a", { status: "En cours de réparation", members: [helper("p2", "2026-12-21T08:00:00Z")] }))).toBe("En cours");
    expect(taskState(task("a", { status: "En cours de réparation" }))).toBe("En pause");
    expect(taskState(task("a", { status: "Bloquée" }))).toBe("Bloquée");
    expect(taskState(task("a", { status: "En attente de pièces" }))).toBe("Bloquée");
    expect(taskState(task("a", { status: "Terminée" }))).toBe("Terminée");
    expect(taskState(task("a", { status: "Terminée", validated_at: "2026-12-21T08:00:00Z" }))).toBe("Validée");
  });

  it("additionne les chronomètres de toute l’équipe", () => {
    const t = task("a", { worked_seconds: 100, timer_started_at: "2026-12-21T08:00:00Z", members: [helper("p2", "2026-12-21T08:01:00Z"), helper("p3")] });
    expect(elapsedSeconds(t, Date.parse("2026-12-21T08:02:00Z"))).toBe(100 + 120 + 60);
  });

  it("l’échéance décide du retard, sinon le créneau prévu", () => {
    const start = toIso(monday, 540);
    expect(isLate(task("a", { planned_start: start }), at(monday, 601))).toBe(true);
    expect(isLate(task("a", { planned_start: start, due_date: "2026-12-22" }), at(monday, 601))).toBe(false);
    expect(isLate(task("a", { due_date: monday }), at(monday, 1000))).toBe(false);
    expect(isLate(task("a", { due_date: monday }), at("2026-12-22", 1))).toBe(true);
    expect(isLate(task("a", { due_date: monday, status: "Terminée" }), at("2026-12-22", 1))).toBe(false);
  });

  it("répartit entre aujourd’hui et à venir", () => {
    const now = at(monday, 600);
    expect(isForToday(task("a", { planned_start: toIso(monday, 840) }), now)).toBe(true);
    expect(isForToday(task("a", { planned_start: toIso("2026-12-22", 540) }), now)).toBe(false);
    expect(isForToday(task("a", { due_date: "2026-12-18" }), now)).toBe(true);
    expect(isForToday(task("a", { priority: "urgente" }), now)).toBe(true);
    expect(isForToday(task("a", { status: "En cours de réparation" }), now)).toBe(true);
    // Affectée sans date : visible dès la connexion
    expect(isForToday(task("a"), now)).toBe(true);
  });

  it("trie par priorité puis par échéance", () => {
    const list = [task("n"), task("h2", { priority: "haute", due_date: "2026-12-24" }), task("u", { priority: "urgente" }), task("h1", { priority: "haute", due_date: "2026-12-22" }), task("b", { priority: "basse" })];
    expect(list.sort(byPriority).map((t) => t.id)).toEqual(["u", "h1", "h2", "n", "b"]);
  });

  it("dépendances : attente signalée, boucles impossibles à choisir", () => {
    const all = [task("a"), task("b", { depends_on: ["a"] }), task("c", { depends_on: ["b"] }), task("autre", { case_id: "x" })];
    expect(waitingFor(all[1]!, all).map((t) => t.id)).toEqual(["a"]);
    expect(waitingFor(all[1]!, [task("a", { status: "Terminée" })])).toEqual([]);
    expect(dependencyChoices("a", "c", all)).toEqual([]);
    expect(dependencyChoices("c", "c", all).map((t) => t.id)).toEqual(["a", "b"]);
    expect(dependencyChoices(null, "c", all).map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("les renforts comptent dans la charge, les conflits et l’occupation", () => {
    const start = toIso(monday, 540);
    const a = task("a", { planned_start: start, planned_minutes: 120, members: [helper("p2")], worked_seconds: 1800 });
    const b = task("b", { assignee_id: "p2", planned_start: start });
    expect(workload("p2", [a, b])).toEqual({ count: 2, minutes: 105 });
    expect(conflicts([a, b], [], defaultPlanning)["b"]).toContain("Salarié déjà occupé sur ce créneau");
    expect(occupancy("p2", [monday], [a, b], [], defaultPlanning).planned).toBe(180);
    expect(assignmentWarnings(b, [a], [], defaultPlanning).length).toBeGreaterThan(0);
    const full = task("long", { planned_start: start, planned_minutes: 900 });
    expect(assignmentWarnings(full, [], [], defaultPlanning)).toContain("Journée surchargée");
    expect(assignmentWarnings(task("libre"), [a, b], [], defaultPlanning)).toEqual([]);
  });

  it("compte ce qui demande une action et ignore les véhicules restitués", () => {
    const d = makeDemo();
    const open = d.cases.filter((c) => !c.returned_at).map((c) => c.id);
    d.cases[0]!.returned_at = "2026-12-20T10:00:00Z";
    d.tasks = [task("1", { case_id: open[1]!, assignee_id: null }), task("2", { case_id: open[1]!, status: "Bloquée" }), task("3", { case_id: open[1]!, status: "Terminée" }), task("4", { case_id: d.cases[0]!.id, assignee_id: null })];
    const { focus, tasks } = boardCounts(d, at(monday, 600));
    expect(tasks).toHaveLength(3);
    expect([focus["a-affecter"], focus.bloquees.concat(focus.pieces), focus["a-valider"]].map((l) => l.length)).toEqual([1, 1, 1]);
    expect(needsAssignee(task("x", { assignee_id: "parti" }), { people: [{ id: "parti", display_name: "Parti", assignable: false }] })).toBe(true);
  });

  it("écart entre temps réel et temps prévu", () => {
    expect(drift({ planned_minutes: 60 }, 5400)).toBe(50);
    expect(drift({ planned_minutes: 60 }, 1800)).toBe(-50);
  });

  it("lit les relations de la base", () => {
    expect(toTask({ id: "t", task_members: [helper("p2")], task_dependencies: [{ depends_on: "a" }] })).toMatchObject({ members: [helper("p2")], depends_on: ["a"], priority: "normale" });
    expect(toTask({ id: "t" })).toMatchObject({ members: [], depends_on: [] });
    expect(toCase({ id: "c", case_members: [{ person_id: "p" }] }).member_ids).toEqual(["p"]);
  });

  it("un blocage rend le véhicule « Bloqué », la réouverture annule le contrôle qualité", () => {
    let d = makeDemo();
    const c = d.cases.find((x) => x.quote_validated_at && !x.returned_at)!;
    const now = "2026-12-21T10:00:00Z";
    d.tasks = d.tasks.filter((t) => t.case_id !== c.id);
    d = demoSaveTask(d, null, c.id, { title: "Peindre", category: "Peinture", assignee_id: "p1", member_ids: ["p1", "p2"], priority: "haute" }, now);
    const id = d.tasks.at(-1)!.id;
    expect(d.tasks.at(-1)!.members.map((m) => m.person_id)).toEqual(["p2"]);
    expect(() => demoTaskAction(d, id, "block", " ", false, now)).toThrow("motif");
    d = demoTaskAction(d, id, "block", "Outil en panne", false, now);
    expect(caseStatus(d.cases.find((x) => x.id === c.id)!, d.tasks)).toBe("Bloqué");
    d = demoTaskAction(d, id, "finish", "", false, now);
    d.cases.find((x) => x.id === c.id)!.quality_checked_at = now;
    d = demoTaskAction(d, id, "reopen", "Coulure", false, now);
    expect(d.cases.find((x) => x.id === c.id)!.quality_checked_at).toBeNull();
    d = demoFollowup(d, c.id, { manager_id: "p1", priority: "urgente" }, now);
    expect(d.cases.find((x) => x.id === c.id)).toMatchObject({ manager_id: "p1", priority: "urgente" });
  });

  it("checklist de restitution : les nouvelles catégories gardent la bonne prestation", () => {
    expect(scopesFor([{ category: "Intervention mécanique" }, { category: "Pare-brise" }, { category: "Démontage" }]).sort()).toEqual(["carrosserie", "mecanique", "vitrage"]);
    expect(scopesFor([{ category: "Nettoyage" }, { category: "Contrôle qualité" }])).toEqual([]);
    expect(scopesFor([{ category: "Mécanique" }, { category: "Carrosserie" }]).sort()).toEqual(["carrosserie", "mecanique"]);
  });
});

describe("Spécialités et progression", () => {
  it("rattache les catégories aux spécialités, même renommées", () => {
    expect([ "Peinture", "Débosselage", "Intervention mécanique", "Préparation peinture", "Contrôle qualité", "Autre"].map(skillFor))
      .toEqual(["peinture", "carrosserie", "mecanique", "preparation", "controle_qualite", null]);
  });
  it("place la spécialité d’abord et signale les absents, sans écarter personne", () => {
    const person = (id: string, skills: string[]) => ({ id, display_name: id, assignable: true, skills });
    const data = {
      people: [person("a", []), person("b", ["peinture"])],
      absences: [{ id: "x", person_id: "b", start_date: "2026-12-10", end_date: "2026-12-11", kind: "Congé" }],
    } as unknown as Parameters<typeof suggestPeople>[1];
    const list = suggestPeople({ category: "Peinture", planned_start: null }, data, "2026-12-10");
    expect(list.map((x) => [x.person.id, x.match, x.absent])).toEqual([["b", true, true], ["a", false, false]]);
  });
  it("n’affiche 100 % qu’une fois l’intervention terminée", () => {
    expect(taskProgress({ status: "En cours de réparation", planned_minutes: 60 }, 1800)).toBe(50);
    expect(taskProgress({ status: "En cours de réparation", planned_minutes: 60 }, 99999)).toBe(95);
    expect(taskProgress({ status: "Terminée", planned_minutes: 60 }, 0)).toBe(100);
  });
});
