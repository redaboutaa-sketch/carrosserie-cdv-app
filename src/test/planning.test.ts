import { describe, expect, it } from "vitest";
import { taskDefaults, demoAction, makeDemo, type Absence, type PlanningSettings, type Task } from "@/lib/workshop";
import { conflicts, elapsedSeconds, freeSlots, isLate, occupancy, timerState, toIso, weekDays } from "@/lib/planning";

const settings: PlanningSettings = {
  opening_start: "08:00",
  opening_end: "18:00",
  break_start: "12:00",
  break_end: "13:00",
  workstations: ["Pont 1"],
};
const monday = "2026-12-21";
function task(id: string, over: Partial<Task>): Task {
  return {
    id,
    case_id: "c",
    title: id,
    description: "",
    category: "Mécanique",
    assignee_id: "p1",
    status: "À faire",
    part: "",
    delivery_date: null,
    notes: "",
    planned_start: toIso(monday, 9 * 60),
    planned_minutes: 60,
    workstation: "",
    urgent: false,
    timer_started_at: null,
    worked_seconds: 0,
    ...taskDefaults,
    ...over,
  };
}

describe("Planning de l’atelier", () => {
  it("l’atelier est ouvert du lundi au vendredi", () => {
    expect(weekDays("2026-12-19")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
  });

  it("détecte un salarié planifié deux fois sur le même créneau", () => {
    const result = conflicts([task("a", {}), task("b", { planned_start: toIso(monday, 9 * 60 + 30) })], [], settings);
    expect(result["a"]).toContain("Salarié déjà occupé sur ce créneau");
    expect(result["b"]).toContain("Salarié déjà occupé sur ce créneau");
  });

  it("détecte un poste ou un pont réservé deux fois, mais pas deux créneaux qui se suivent", () => {
    const overlap = conflicts(
      [task("a", { workstation: "Pont 1" }), task("b", { assignee_id: "p2", workstation: "Pont 1" })],
      [],
      settings,
    );
    expect(overlap["b"]).toEqual(["Poste déjà occupé sur ce créneau"]);
    const following = conflicts([task("a", {}), task("b", { planned_start: toIso(monday, 10 * 60) })], [], settings);
    expect(following).toEqual({});
  });

  it("signale une intervention hors horaires, un jour fermé ou pendant un congé", () => {
    const absences: Absence[] = [{ id: "x", person_id: "p1", kind: "Congé", start_date: monday, end_date: monday, note: "" }];
    expect(conflicts([task("a", { planned_start: toIso(monday, 17 * 60 + 30) })], [], settings)["a"]).toEqual([
      "Hors des horaires d’ouverture",
    ]);
    expect(conflicts([task("a", { planned_start: toIso("2026-12-19", 9 * 60) })], [], settings)["a"]).toEqual([
      "Jour de fermeture",
    ]);
    expect(conflicts([task("a", {})], absences, settings)["a"]).toEqual(["Salarié absent ce jour"]);
  });

  it("ignore les interventions terminées dans les conflits", () => {
    expect(conflicts([task("a", { status: "Terminée" }), task("b", {})], [], settings)).toEqual({});
  });

  it("calcule le taux d’occupation hors pause et hors congé", () => {
    const tasks = [task("a", { planned_minutes: 270 })];
    // 8h–18h moins 1 h de pause = 9 h par jour.
    expect(occupancy("p1", [monday], tasks, [], settings)).toEqual({ planned: 270, available: 540, rate: 50 });
    const absences: Absence[] = [{ id: "x", person_id: "p1", kind: "Congé", start_date: "2026-12-22", end_date: "2026-12-23", note: "" }];
    expect(occupancy("p1", weekDays(monday), tasks, absences, settings).available).toBe(3 * 540);
  });

  it("propose les créneaux libres autour des interventions et de la pause", () => {
    expect(freeSlots("p1", monday, [task("a", {})], [], settings)).toEqual([
      { start: 480, end: 540 },
      { start: 600, end: 720 },
      { start: 780, end: 1080 },
    ]);
  });

  it("le chronomètre additionne le temps cumulé et la période en cours", () => {
    const started = "2026-12-21T08:00:00.000Z";
    const running = task("a", { status: "En cours de réparation", worked_seconds: 600, timer_started_at: started });
    expect(elapsedSeconds(running, Date.parse(started) + 90_000)).toBe(690);
    expect(timerState(running)).toBe("running");
    const paused = { ...running, timer_started_at: null };
    expect(elapsedSeconds(paused, Date.parse(started) + 90_000)).toBe(600);
    expect(timerState(paused)).toBe("paused");
    expect(timerState(task("b", {}))).toBe("idle");
  });

  it("une intervention non terminée après son créneau est en retard", () => {
    const end = Date.parse(toIso(monday, 10 * 60));
    expect(isLate(task("a", {}), end + 1)).toBe(true);
    expect(isLate(task("a", {}), end - 1)).toBe(false);
    expect(isLate(task("a", { status: "Terminée" }), end + 1)).toBe(false);
  });

  it("planifie puis retire une intervention en démonstration, en prévenant le salarié", () => {
    const start = toIso(monday, 14 * 60);
    let d = demoAction(makeDemo(new Date(2026, 11, 21)), "task_plan", "t-4-2", { planned_start: start, planned_minutes: "120", workstation: "Pont 2", urgent: "true", expected_return_date: "2026-12-23" }, "2026-12-21T08:00:00Z");
    const planned = d.tasks.find((t) => t.id === "t-4-2");
    expect(planned).toMatchObject({ planned_start: start, planned_minutes: 120, workstation: "Pont 2", urgent: true });
    expect(d.cases.find((c) => c.id === "demo-4")?.expected_return_date).toBe("2026-12-23");
    expect(d.notifications[0]?.recipient_id).toBe(planned?.assignee_id);
    d = demoAction(d, "task_plan", "t-4-2", { planned_start: "" }, "2026-12-21T08:01:00Z");
    expect(d.tasks.find((t) => t.id === "t-4-2")?.planned_start).toBeNull();
    expect(() => demoAction(d, "task_plan", "t-4-2", { planned_minutes: "5" }, "2026-12-21T08:02:00Z")).toThrow("Durée prévue invalide");
  });

  it("refuse une absence dont la fin précède le début", () => {
    expect(() => demoAction(makeDemo(), "absence_save", null, { person_id: "person-1", start_date: "2026-12-22", end_date: "2026-12-21" }, "n")).toThrow();
  });
});
