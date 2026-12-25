import type { Absence, PlanningSettings, Task } from "./workshop";

/** Technicien principal et collaborateurs supplémentaires. */
export const workersOf = (task: Pick<Task, "assignee_id"> & Partial<Pick<Task, "members">>) =>
  [task.assignee_id, ...(task.members ?? []).map((m) => m.person_id)].filter((id): id is string => !!id);

export const planViews = ["jour", "semaine", "mois"] as const;
export type PlanView = (typeof planViews)[number];
type Timed = Pick<Task, "worked_seconds" | "timer_started_at"> & Partial<Pick<Task, "members">>;
type Planned = Pick<Task, "id" | "assignee_id" | "status" | "planned_start" | "planned_minutes" | "workstation"> & Partial<Pick<Task, "members">>;

export function minutesOf(time: string) {
  const [h, m] = time.split(":");
  return Number(h ?? 0) * 60 + Number(m ?? 0);
}
export function timeOf(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function parseDay(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}
export function addDays(key: string, n: number) {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
export function isWorkingDay(key: string) {
  const weekday = parseDay(key).getDay();
  return weekday >= 1 && weekday <= 5;
}
export function nextWorkingDay(key: string) {
  let day = key;
  while (!isWorkingDay(day)) day = addDays(day, 1);
  return day;
}
export function weekDays(key: string) {
  const weekday = parseDay(key).getDay();
  const monday = addDays(key, weekday === 0 ? -6 : 1 - weekday);
  return [0, 1, 2, 3, 4].map((n) => addDays(monday, n));
}
export function monthDays(key: string) {
  const first = parseDay(key);
  first.setDate(1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const days: string[] = [];
  for (let monday = weekDays(dayKey(first))[0] ?? key; monday <= dayKey(last); monday = addDays(monday, 7))
    days.push(...weekDays(monday));
  return days;
}
export function periodDays(view: PlanView, key: string) {
  return view === "jour" ? [key] : view === "semaine" ? weekDays(key) : monthDays(key);
}
export function shiftPeriod(view: PlanView, key: string, direction: 1 | -1) {
  if (view === "semaine") return addDays(key, 7 * direction);
  if (view === "mois") {
    const d = parseDay(key);
    return dayKey(new Date(d.getFullYear(), d.getMonth() + direction, 1));
  }
  let day = addDays(key, direction);
  while (!isWorkingDay(day)) day = addDays(day, direction);
  return day;
}
export function toIso(day: string, minutes: number) {
  const d = parseDay(day);
  d.setMinutes(minutes);
  return d.toISOString();
}
export function snap(minutes: number, step = 15) {
  return Math.round(minutes / step) * step;
}
/** Créneau prévu, en minutes depuis minuit (heure locale de l’atelier). */
export function taskSlot(task: Pick<Task, "planned_start" | "planned_minutes">) {
  if (!task.planned_start) return null;
  const d = new Date(task.planned_start);
  const start = d.getHours() * 60 + d.getMinutes();
  return { day: dayKey(d), start, end: start + task.planned_minutes };
}
/** Temps réellement travaillé : le cumul enregistré plus le chronomètre en cours. */
export function elapsedSeconds(task: Timed, nowMs: number) {
  return [task.timer_started_at, ...(task.members ?? []).map((m) => m.timer_started_at)].reduce(
    (sum, from) => (from ? sum + Math.max(0, Math.floor((nowMs - new Date(from).getTime()) / 1000)) : sum),
    task.worked_seconds,
  );
}
export const isRunning = (task: Partial<Pick<Task, "timer_started_at" | "members">>) =>
  !!task.timer_started_at || !!task.members?.some((m) => m.timer_started_at);
export function timerState(task: Timed & Pick<Task, "status">) {
  if (task.status !== "En cours de réparation") return "idle" as const;
  return isRunning(task) ? ("running" as const) : ("paused" as const);
}
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
export function durationLabel(minutes: number) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m / 60} h`;
}
export function absenceOn(personId: string | null, day: string, absences: Absence[]) {
  return absences.find((a) => a.person_id === personId && a.start_date <= day && a.end_date >= day);
}
export function openMinutes(settings: PlanningSettings) {
  const pause =
    settings.break_start && settings.break_end
      ? minutesOf(settings.break_end) - minutesOf(settings.break_start)
      : 0;
  return Math.max(0, minutesOf(settings.opening_end) - minutesOf(settings.opening_start) - pause);
}
/** Motifs de conflit par intervention planifiée et non terminée. */
export function conflicts(tasks: Planned[], absences: Absence[], settings: PlanningSettings) {
  const open = minutesOf(settings.opening_start);
  const close = minutesOf(settings.opening_end);
  const planned = tasks.flatMap((task) => {
    const slot = task.status === "Terminée" ? null : taskSlot(task);
    return slot ? [{ task, slot }] : [];
  });
  const result: Record<string, string[]> = {};
  for (const { task, slot } of planned) {
    const reasons: string[] = [];
    if (!isWorkingDay(slot.day)) reasons.push("Jour de fermeture");
    else if (slot.start < open || slot.end > close) reasons.push("Hors des horaires d’ouverture");
    const workers = workersOf(task);
    if (workers.some((id) => absenceOn(id, slot.day, absences))) reasons.push("Salarié absent ce jour");
    const overlapping = planned.filter(
      (other) =>
        other.task.id !== task.id &&
        other.slot.day === slot.day &&
        other.slot.start < slot.end &&
        slot.start < other.slot.end,
    );
    if (overlapping.some((o) => workersOf(o.task).some((id) => workers.includes(id))))
      reasons.push("Salarié déjà occupé sur ce créneau");
    if (task.workstation && overlapping.some((o) => o.task.workstation === task.workstation))
      reasons.push("Poste déjà occupé sur ce créneau");
    if (reasons.length) result[task.id] = reasons;
  }
  return result;
}
/** Taux d’occupation : minutes planifiées rapportées aux minutes d’ouverture hors pause et absences. */
export function occupancy(
  personId: string,
  days: string[],
  tasks: Planned[],
  absences: Absence[],
  settings: PlanningSettings,
) {
  const perDay = openMinutes(settings);
  const available = days.filter((day) => isWorkingDay(day) && !absenceOn(personId, day, absences)).length * perDay;
  const planned = tasks.reduce((sum, task) => {
    const slot = workersOf(task).includes(personId) ? taskSlot(task) : null;
    return slot && days.includes(slot.day) ? sum + task.planned_minutes : sum;
  }, 0);
  return { planned, available, rate: available ? Math.round((planned / available) * 100) : planned ? 100 : 0 };
}
/** Créneaux libres d’un salarié sur une journée, hors pause, absence et interventions prévues. */
export function freeSlots(
  personId: string,
  day: string,
  tasks: Planned[],
  absences: Absence[],
  settings: PlanningSettings,
) {
  if (!isWorkingDay(day) || absenceOn(personId, day, absences)) return [];
  const busy = tasks.flatMap((task) => {
    const slot = workersOf(task).includes(personId) && task.status !== "Terminée" ? taskSlot(task) : null;
    return slot && slot.day === day ? [{ start: slot.start, end: slot.end }] : [];
  });
  if (settings.break_start && settings.break_end)
    busy.push({ start: minutesOf(settings.break_start), end: minutesOf(settings.break_end) });
  busy.sort((a, b) => a.start - b.start);
  const free: { start: number; end: number }[] = [];
  let cursor = minutesOf(settings.opening_start);
  const close = minutesOf(settings.opening_end);
  for (const b of busy) {
    if (b.start - cursor >= 15) free.push({ start: cursor, end: Math.min(b.start, close) });
    cursor = Math.max(cursor, b.end);
  }
  if (close - cursor >= 15) free.push({ start: cursor, end: close });
  return free.filter((slot) => slot.end > slot.start);
}
/** L’échéance fait foi ; sans échéance, la fin du créneau prévu. Même règle que `workshop_pulse` en base. */
export function isLate(task: Pick<Task, "status" | "planned_start" | "planned_minutes"> & Partial<Pick<Task, "due_date">>, nowMs: number) {
  if (task.status === "Terminée") return false;
  if (task.due_date) return task.due_date < dayKey(new Date(nowMs));
  if (!task.planned_start) return false;
  return new Date(task.planned_start).getTime() + task.planned_minutes * 60_000 < nowMs;
}
/** Répartit en colonnes les interventions qui se chevauchent dans une même colonne du planning. */
export function lanes(items: { id: string; start: number; end: number }[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const ends: number[] = [];
  const result: Record<string, { lane: number; count: number }> = {};
  for (const item of sorted) {
    let lane = ends.findIndex((end) => end <= item.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = item.end;
    result[item.id] = { lane, count: 1 };
  }
  for (const item of sorted) {
    const entry = result[item.id];
    if (!entry) continue;
    const overlaps = sorted.filter((o) => o.start < item.end && item.start < o.end);
    entry.count = Math.max(...overlaps.map((o) => (result[o.id]?.lane ?? 0) + 1));
  }
  return result;
}
export function categorySlug(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "-");
}
