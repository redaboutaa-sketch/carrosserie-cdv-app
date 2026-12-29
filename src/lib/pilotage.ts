import type { Absence, Case, PlanningSettings, Priority, Task, WorkshopData } from "./workshop";
import { assignablePeople, caseStatus, CONTROL, isPresent, isReceived, priorities, READY, taskDefaults } from "./workshop";
import { absenceOn, conflicts, dayKey, isLate, isRunning, isWorkingDay, occupancy, taskSlot, workersOf } from "./planning";

/** Pilotage de l’atelier : états affichés, tris et alertes. Les règles qui font foi sont dans la base (0026). */
export const taskStates = ["À affecter", "À faire", "En cours", "En pause", "Bloquée", "Terminée", "Validée"] as const;
export type TaskState = (typeof taskStates)[number];

/** État affiché, déduit du statut enregistré, de l’affectation, des chronomètres et de la validation. */
export function taskState(t: Pick<Task, "status" | "assignee_id" | "validated_at" | "timer_started_at" | "members">): TaskState {
  if (t.status === "Terminée") return t.validated_at ? "Validée" : "Terminée";
  if (t.status === "Bloquée" || t.status === "En attente de pièces") return "Bloquée";
  if (t.status === "En cours de réparation") return isRunning(t) ? "En cours" : "En pause";
  return t.assignee_id ? "À faire" : "À affecter";
}
/** Spécialités proposées dans « Utilisateurs ». Elles orientent l’affectation, sans jamais l’empêcher. */
export const skillLabels: Record<string, string> = {
  carrosserie: "Carrosserie",
  peinture: "Peinture",
  mecanique: "Mécanique",
  preparation: "Préparation",
  controle_qualite: "Contrôle qualité",
};
/** Spécialité attendue pour une catégorie ; les catégories sont modifiables, on se fie donc aux mots. */
export function skillFor(category: string): string | null {
  const c = category.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/controle/.test(c)) return "controle_qualite";
  if (/prepar|nettoy/.test(c)) return "preparation";
  if (/peint|vernis/.test(c)) return "peinture";
  if (/mecan|diagnos|rapide|frein|pneu/.test(c)) return "mecanique";
  if (/carross|debossel|demont|remont|pieces|pare-brise|vitrage/.test(c)) return "carrosserie";
  return null;
}
/** Personnes affectables, celles de la spécialité d’abord, avec leur absence éventuelle le jour prévu. */
export function suggestPeople(
  task: Pick<Task, "category" | "planned_start"> & Partial<Pick<Task, "assignee_id">>,
  data: Pick<WorkshopData, "people" | "absences">,
  today: string,
) {
  const skill = skillFor(task.category);
  const day = task.planned_start ? dayKey(new Date(task.planned_start)) : today;
  return assignablePeople(data.people, task.assignee_id)
    .map((person) => ({ person, match: !!skill && !!person.skills?.includes(skill), absent: !!absenceOn(person.id, day, data.absences) }))
    .sort((a, b) => Number(b.match) - Number(a.match));
}
/** Avancement d’une intervention : terminée = 100 %, sinon temps passé sur temps prévu, plafonné à 95 %. */
export const taskProgress = (t: Pick<Task, "status" | "planned_minutes">, seconds: number) =>
  t.status === "Terminée" ? 100 : Math.min(95, Math.round((seconds / 60 / t.planned_minutes) * 100));

export const isOpen = (t: Pick<Task, "status">) => t.status !== "Terminée";
export const blockText = (t: Pick<Task, "status" | "part" | "block_reason">) =>
  t.status === "En attente de pièces" ? `Pièce attendue : ${t.part || t.block_reason || "référence non renseignée"}` : t.block_reason;

const rank = (p?: Priority) => priorities.indexOf(p ?? "normale");
export const byPriority = (a: Pick<Task, "priority" | "due_date" | "planned_start">, b: Pick<Task, "priority" | "due_date" | "planned_start">) =>
  rank(a.priority) - rank(b.priority) ||
  (a.due_date ?? a.planned_start ?? "9999").localeCompare(b.due_date ?? b.planned_start ?? "9999");
export const casePriority = (a: Case, b: Case) =>
  rank(a.priority) - rank(b.priority) || (a.expected_return_date ?? "9999").localeCompare(b.expected_return_date ?? "9999");

/** Interventions à terminer avant de commencer celle-ci. */
export const waitingFor = (task: Pick<Task, "depends_on">, tasks: Task[]) => tasks.filter((t) => task.depends_on.includes(t.id) && isOpen(t));

/** Dépendances possibles : même dossier, sans créer de boucle. */
export function dependencyChoices(taskId: string | null, caseId: string, tasks: Task[]) {
  const own = tasks.filter((t) => t.case_id === caseId && t.id !== taskId);
  if (!taskId) return own;
  const after = new Set([taskId]);
  for (let size = 0; size !== after.size; ) {
    size = after.size;
    for (const t of own) if (t.depends_on.some((d) => after.has(d))) after.add(t.id);
  }
  return own.filter((t) => !after.has(t.id));
}

/** Aujourd’hui : déjà commencé, prévu ou dû au plus tard aujourd’hui, ou urgent. Le reste est à venir. */
export function isForToday(t: Task, nowMs: number) {
  const today = dayKey(new Date(nowMs));
  const day = taskSlot(t)?.day;
  return t.status === "En cours de réparation" || t.priority === "urgente" || !day || day <= today || (!!t.due_date && t.due_date <= today);
}

/** Travail restant d’une personne : temps prévu moins temps déjà passé, partagé entre les personnes affectées. */
export function workload(personId: string, tasks: Task[]) {
  const own = tasks.filter((t) => isOpen(t) && workersOf(t).includes(personId));
  const minutes = own.reduce((sum, t) => sum + Math.max(0, t.planned_minutes - t.worked_seconds / 60) / workersOf(t).length, 0);
  return { count: own.length, minutes: Math.round(minutes) };
}

/** Alertes données après une affectation : elles préviennent, sans jamais empêcher. */
export function assignmentWarnings(task: Task, tasks: Task[], absences: Absence[], settings: PlanningSettings) {
  const all = [...tasks.filter((t) => t.id !== task.id), task];
  const out = [...(conflicts(all, absences, settings)[task.id] ?? [])];
  const day = taskSlot(task)?.day;
  if (day && isWorkingDay(day))
    for (const id of workersOf(task)) if (occupancy(id, [day], all, absences, settings).rate > 100) out.push("Journée surchargée");
  return [...new Set(out)];
}

/** Interventions des véhicules physiquement à l’atelier : la charge réelle ne compte pas les travaux seulement préparés. */
export function presentTasks(data: Pick<WorkshopData, "cases" | "tasks">) {
  const inside = new Set(data.cases.filter(isPresent).map((c) => c.id));
  return data.tasks.filter((t) => inside.has(t.case_id));
}
/** Pourquoi l’intervention ne peut pas commencer ; la base applique la même règle. */
export const startHold = (t: Pick<Task, "quote_hold">, c: Pick<Case, "reception_origin"> | undefined) =>
  c && !isReceived(c) ? "Véhicule pas encore réceptionné" : t.quote_hold ? "Travail supplémentaire : accord du client attendu" : "";

export type Focus = "aujourdhui" | "a-affecter" | "a-planifier" | "bloquees" | "pieces" | "retard" | "a-valider";
export function boardCounts(data: WorkshopData, nowMs: number) {
  const active = data.cases.filter((c) => !c.returned_at && !c.closed_at);
  const ids = new Set(active.map((c) => c.id));
  // Les travaux préparés avant l’arrivée du véhicule s’affectent et se planifient, sans compter comme de l’activité.
  const tasks = data.tasks.filter((t) => ids.has(t.case_id));
  const present = presentTasks(data);
  const idle = (t: Task) => isOpen(t) && needsAssignee(t, data);
  const cases = active.filter(isPresent);
  return {
    tasks,
    present: cases,
    expected: active.filter((c) => !isReceived(c) && tasks.some((t) => t.case_id === c.id)),
    control: cases.filter((c) => caseStatus(c, data.tasks) === CONTROL),
    ready: cases.filter((c) => caseStatus(c, data.tasks) === READY),
    focus: {
      aujourdhui: present.filter((t) => isOpen(t) && isForToday(t, nowMs)),
      "a-affecter": tasks.filter(idle),
      "a-planifier": tasks.filter((t) => t.status === "À faire" && !t.planned_start),
      retard: present.filter((t) => isLate(t, nowMs)),
      bloquees: present.filter((t) => t.status === "Bloquée"),
      pieces: present.filter((t) => t.status === "En attente de pièces"),
      "a-valider": present.filter((t) => taskState(t) === "Terminée"),
    } satisfies Record<Focus, Task[]>,
  };
}
/** Sans technicien, ou affectée à un compte qui ne peut plus travailler (désactivé, changement de rôle). */
export const needsAssignee = (t: Pick<Task, "assignee_id">, data: Pick<WorkshopData, "people">) =>
  !t.assignee_id || data.people.find((p) => p.id === t.assignee_id)?.assignable === false;

/** Écart entre temps réel et temps prévu, en pourcentage du prévu. */
export const drift = (t: Pick<Task, "planned_minutes">, seconds: number) => Math.round((seconds / 60 / t.planned_minutes - 1) * 100);

/* — Démonstration locale : même comportement visible que les fonctions de la base, sans les droits. — */
export type TaskInput = Partial<{
  title: string;
  description: string;
  category: string;
  assignee_id: string;
  member_ids: string[];
  priority: Priority;
  planned_start: string;
  planned_minutes: string;
  due_date: string;
  workstation: string;
  depends_on: string[];
  damage_ids: string[];
  /** Travail découvert après la réception, à faire accepter avant de commencer. */
  needs_quote: boolean;
}>;
export type FollowupInput = Partial<{ manager_id: string; member_ids: string[]; priority: Priority; expected_return_date: string }>;
export type TaskCommand = "start" | "pause" | "block" | "finish" | "validate" | "reopen";

const log = (d: WorkshopData, case_id: string, title: string, now: string) =>
  d.events.unshift({ id: `event-${now}-${d.events.length}`, case_id, title, created_at: now, actor_id: null });

export function demoSaveTask(data: WorkshopData, id: string | null, caseId: string, p: TaskInput, now: string) {
  const d = structuredClone(data);
  let t = d.tasks.find((x) => x.id === id);
  if (!t) {
    t = {
      ...taskDefaults, id: `task-${now}`, case_id: caseId, title: "", description: "", category: "", assignee_id: null, status: "À faire", part: "",
      delivery_date: null, notes: "", planned_start: null, planned_minutes: 60, workstation: "", urgent: false, timer_started_at: null, worked_seconds: 0,
    };
    d.tasks.push(t);
  }
  const { member_ids, planned_minutes, planned_start, due_date, assignee_id, ...rest } = p;
  Object.assign(t, rest);
  if (assignee_id !== undefined) t.assignee_id = assignee_id || null;
  if (planned_start !== undefined) t.planned_start = planned_start || null;
  if (due_date !== undefined) t.due_date = due_date || null;
  if (planned_minutes) t.planned_minutes = Number(planned_minutes);
  if (member_ids) t.members = member_ids.map((person_id) => ({ person_id, timer_started_at: null }));
  t.members = t.members.filter((m) => m.person_id !== t.assignee_id);
  t.urgent = t.priority === "urgente";
  if (!t.title.trim()) throw Error("Renseignez l’intitulé de l’intervention");
  log(d, t.case_id, `${id ? "Intervention modifiée" : "Intervention ajoutée"} · ${t.title}`, now);
  return d;
}
export function demoFollowup(data: WorkshopData, caseId: string, p: FollowupInput, now: string) {
  const d = structuredClone(data);
  const c = d.cases.find((x) => x.id === caseId);
  if (!c) throw Error("Dossier introuvable");
  if (p.manager_id !== undefined) c.manager_id = p.manager_id || null;
  if (p.member_ids) c.member_ids = p.member_ids;
  if (p.priority) c.priority = p.priority;
  if (p.expected_return_date !== undefined) c.expected_return_date = p.expected_return_date || null;
  log(d, caseId, "Suivi du dossier modifié", now);
  return d;
}
export function demoTaskAction(data: WorkshopData, id: string, action: TaskCommand, reason: string, parts: boolean, now: string) {
  const d = structuredClone(data);
  const t = d.tasks.find((x) => x.id === id);
  if (!t) throw Error("Intervention introuvable");
  const hold = startHold(t, d.cases.find((c) => c.id === t.case_id));
  if ((action === "start" || action === "finish") && hold) throw Error(hold);
  if (action === "start" && !t.assignee_id) throw Error("Affectez d’abord un technicien");
  if ((action === "block" || action === "reopen") && reason.trim().length < 3) throw Error("Indiquez un motif");
  t.worked_seconds += t.timer_started_at ? Math.max(0, Math.round((Date.parse(now) - Date.parse(t.timer_started_at)) / 1000)) : 0;
  t.timer_started_at = action === "start" ? now : null;
  if (action === "start") t.status = "En cours de réparation";
  if (action === "block") t.status = parts ? "En attente de pièces" : "Bloquée";
  if (action === "finish") t.status = "Terminée";
  if (action === "reopen") t.status = "À faire";
  t.block_reason = action === "block" ? reason : "";
  t.finished_at = t.status === "Terminée" ? (t.finished_at ?? now) : null;
  t.validated_at = action === "validate" ? now : null;
  if (t.status !== "Terminée") for (const c of d.cases) if (c.id === t.case_id) c.quality_checked_at = null;
  log(d, t.case_id, `${t.title} · ${taskState(t)}`, now);
  return d;
}

/* — Du devis aux interventions — */
export type QuoteLine = { quote_id: string; number: string; line: number; type: "travail" | "piece" | "autre"; kind: string; label: string; qty: number; minutes: number | null; task_id: string | null; accepted?: boolean };
const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
/** Catégorie proposée pour une ligne de devis, parmi celles de l’atelier. Le chef d’atelier la modifie librement. */
export function categoryFor(line: Pick<QuoteLine, "kind" | "label">, categories: string[]) {
  const text = plain(line.label);
  const rules: [RegExp, string[]][] = [
    [/prepar|poncage|appret/, ["Préparation peinture", "Peinture"]],
    [/peint|peind|vernis|\blaque|raccord/, ["Peinture"]],
    [/pare-brise|vitrage|lunette/, ["Pare-brise"]],
    [/nettoy|lavage/, ["Nettoyage"]],
    [/diagnos|recherche de panne/, ["Diagnostic"]],
    [/debossel|redress/, ["Débosselage"]],
    [/remplac|depose.*repose|echange/, ["Remplacement de pièces"]],
    [/remont/, ["Remontage"]],
    [/demont|depose/, ["Démontage"]],
    [/frein|vidange|moteur|mecan|geometrie|pneu|suspension|climat/, ["Intervention mécanique", "Mécanique"]],
  ];
  if (line.kind === "Peinture" && !/prepar|poncage|appret/.test(text)) rules.unshift([/./, ["Peinture"]]);
  for (const [re, names] of rules) if (re.test(text)) for (const n of names) if (categories.includes(n)) return n;
  return ["Réparation carrosserie", "Carrosserie"].find((n) => categories.includes(n)) ?? categories[0] ?? "";
}
/** Ordre habituel des travaux : démontage, tôlerie et mécanique, préparation, peinture, remontage, nettoyage. */
export function workRank(category: string) {
  const c = plain(category);
  if (/diagnos/.test(c)) return 0;
  if (/demont/.test(c)) return 1;
  if (/prepar/.test(c)) return 3;
  if (/peint/.test(c)) return 4;
  if (/remont/.test(c)) return 5;
  if (/nettoy|controle/.test(c)) return 6;
  return 2;
}
export type WorkItem = { key: string; on: boolean; lines: QuoteLine[]; task_id: string; title: string; description: string; category: string; minutes: number; assignee_id: string; member_ids: string[]; after: string };
const itemOf = (l: QuoteLine, categories: string[]): WorkItem => ({
  key: `${l.quote_id}-${l.line}`, on: true, lines: [l], task_id: "", title: l.label.slice(0, 200), description: "", category: categoryFor(l, categories),
  minutes: Math.max(15, Math.min(6000, l.minutes ?? 60)), assignee_id: "", member_ids: [], after: "",
});
/** Une intervention proposée par ligne de main-d’œuvre pas encore prévue, dans l’ordre habituel des travaux. Aucun technicien n’est choisi. */
export function proposeWork(lines: QuoteLine[], categories: string[]): WorkItem[] {
  const items = lines.filter((l) => l.type === "travail" && !l.task_id).map((l) => itemOf(l, categories)).sort((a, b) => workRank(a.category) - workRank(b.category));
  return items.map((item, i) => ({ ...item, after: items.slice(0, i).reverse().find((x) => workRank(x.category) < workRank(item.category))?.key ?? "" }));
}
export function mergeWork(items: WorkItem[], from: string, into: string): WorkItem[] {
  const source = items.find((x) => x.key === from);
  if (!source || from === into) return items;
  const rest = items.filter((x) => x.key !== from);
  return rest.map((x, i) => {
    const next = x.key === into ? { ...x, on: true, lines: [...x.lines, ...source.lines], minutes: Math.min(6000, x.minutes + source.minutes) } : x;
    const after = next.after === from ? into : next.after;
    return { ...next, after: after && rest.findIndex((y) => y.key === after) < i ? after : "" };
  });
}
export function splitWork(items: WorkItem[], key: string, categories: string[]): WorkItem[] {
  return items.flatMap((x) => {
    if (x.key !== key) return [x];
    const [first, ...others] = x.lines.map((l) => itemOf(l, categories));
    return [{ ...first!, key, assignee_id: x.assignee_id, member_ids: x.member_ids, after: x.after }, ...others];
  });
}
/** Envoi à la base : seules les interventions cochées ; « après » devient un rang. */
export function workPayload(items: WorkItem[]) {
  const on = items.filter((x) => x.on);
  return on.map((x) => {
    const lines = x.lines.map(({ quote_id, line }) => ({ quote_id, line }));
    if (x.task_id) return { task_id: x.task_id, lines };
    const after = on.findIndex((y) => y.key === x.after);
    return {
      title: x.title.trim(), description: x.description, category: x.category, planned_minutes: x.minutes, lines,
      ...(x.assignee_id ? { assignee_id: x.assignee_id, member_ids: x.member_ids.filter((id) => id !== x.assignee_id) } : {}),
      ...(after >= 0 && after < on.indexOf(x) ? { after: after + 1 } : {}),
    };
  });
}
