export const taskStatuses = [
  "À faire",
  "En attente de pièces",
  "Bloquée",
  "En cours de réparation",
  "Terminée",
] as const;
export type TaskStatus = (typeof taskStatuses)[number];
/** Catégories de la démonstration ; en réel, la liste vient de `task_categories` et se modifie dans Paramètres. */
export const taskCategories = [
  "Diagnostic",
  "Démontage",
  "Débosselage",
  "Réparation carrosserie",
  "Remplacement de pièces",
  "Préparation peinture",
  "Peinture",
  "Remontage",
  "Intervention mécanique",
  "Pare-brise",
  "Service rapide",
  "Nettoyage",
  "Contrôle qualité",
] as const;
export const priorities = ["urgente", "haute", "normale", "basse"] as const;
export type Priority = (typeof priorities)[number];
export const priorityLabels: Record<Priority, string> = { urgente: "Urgente", haute: "Haute", normale: "Normale", basse: "Basse" };
export type Role = "accueil" | "administratif" | "technicien" | "responsable" | "super_admin" | "chef_atelier" | "carrossier" | "peintre";
export type Task = {
  id: string;
  case_id: string;
  title: string;
  description: string;
  category: string;
  assignee_id: string | null;
  status: TaskStatus;
  part: string;
  delivery_date: string | null;
  notes: string;
  planned_start: string | null;
  planned_minutes: number;
  workstation: string;
  urgent: boolean;
  timer_started_at: string | null;
  /** Temps total déjà enregistré, toutes personnes confondues. */
  worked_seconds: number;
  priority: Priority;
  due_date: string | null;
  block_reason: string;
  /** Pièces reçues : prête à reprendre, chronomètre toujours arrêté. */
  ready_at: string | null;
  finished_at: string | null;
  validated_at: string | null;
  /** Créée avant l’accord sur le devis (diagnostic, démontage) : ne compte pas comme réparation. */
  before_quote?: boolean;
  /** Travail supplémentaire : le client n’a pas encore accepté le devis complémentaire. */
  quote_hold?: boolean;
  needs_quote?: boolean;
  damage_ids: string[];
  /** Collaborateurs supplémentaires, chacun avec son chronomètre. */
  members: { person_id: string; timer_started_at: string | null }[];
  /** Interventions du même dossier à terminer avant celle-ci. */
  depends_on: string[];
};
export const taskDefaults = {
  priority: "normale" as Priority,
  due_date: null,
  block_reason: "",
  finished_at: null,
  validated_at: null,
  ready_at: null as string | null,
  damage_ids: [] as string[],
  members: [] as Task["members"],
  depends_on: [] as string[],
};
export type Absence = {
  id: string;
  person_id: string;
  kind: string;
  start_date: string;
  end_date: string;
  note: string;
};
export type PlanningSettings = {
  opening_start: string;
  opening_end: string;
  break_start: string | null;
  break_end: string | null;
  workstations: string[];
};
export const defaultPlanning: PlanningSettings = {
  opening_start: "08:00",
  opening_end: "18:00",
  break_start: null,
  break_end: null,
  workstations: [],
};
/** État du devis initial du dossier, calculé par la base (`quote_state`). */
export type QuoteState = "aucun" | "brouillon" | "finalise" | "envoye" | "expire" | "refuse" | "annule" | "accepte";
export type Case = {
  id: string;
  /** Qualité des données (migration 0037). */
  customer_id?: string | null;
  care_mode?: string;
  care_note?: string;
  damage?: string;
  quality_grace?: boolean;
  quote_state?: QuoteState;
  /** Présence à l’atelier : « devis » (réceptionné sur un devis accepté) ou « historique » (déjà là avant cette règle) ; vide sinon. */
  reception_origin?: "" | "devis" | "historique";
  received_at?: string | null;
  received_by?: string | null;
  reception_quote_id?: string | null;
  reception_inspection_id?: string | null;
  /** Rendez-vous d’estimation, possible avant tout devis. */
  estimate_at?: string | null;
  /** Rendez-vous de réception ; provisoire tant que `reception_confirmed_at` est vide. */
  reception_at?: string | null;
  reception_confirmed_at?: string | null;
  /** Numéro de dossier attribué par la base. */
  number?: number;
  vehicle_id?: string | null;
  plate: string;
  brand: string;
  model: string;
  mileage: number;
  entry_date: string;
  client_name: string;
  phone: string;
  reason: string;
  notes: string;
  quote_reference: string;
  quote_validated_at: string | null;
  quote_method: string | null;
  quote_validated_by: string | null;
  returned_at: string | null;
  /** Contrôle qualité conforme : obligatoire avant de prévenir le client et de restituer. */
  quality_checked_at?: string | null;
  quality_checked_by?: string | null;
  quality_notes?: string;
  expected_return_date?: string | null;
  manager_id?: string | null;
  priority?: Priority;
  member_ids?: string[];
  /** Accords du client pour un diagnostic ou un démontage avant devis. */
  authorizations?: Authorization[];
  /** Restitution autorisée malgré des travaux ouverts (administration, motif obligatoire). */
  return_override_at?: string | null;
  /** Travaux autorisés sans état des lieux d’entrée signé. */
  reception_waived_at?: string | null;
  reception_waived_by?: string | null;
  reception_waiver_reason?: string;
  sent_to_workshop_at?: string | null;
  sent_to_workshop_by?: string | null;
  return_override_by?: string | null;
  return_override_reason?: string;
  created_at: string;
  /** Clôture administrative et financière, distincte de la restitution (`returned_at`). */
  closed_at?: string | null;
  closed_by?: string | null;
  closing_note?: string;
  ready_email_status: string;
  ready_email_recipient: string;
  ready_email_attempted_at: string | null;
  ready_email_sent_at: string | null;
  ready_email_provider_id: string;
  ready_email_error: string;
  ready_email_attempt_id: string | null;
};
export type Authorization = {
  id: string;
  method: string;
  obtained_at: string;
  collected_by: string;
  notes: string;
  proof_path: string;
  actor_id: string | null;
  created_at: string;
};
export type Notice = {
  id: string;
  case_id: string;
  title: string;
  created_at: string;
  recipient_id: string | null;
  read_at: string | null;
  task_id?: string | null;
  kind?: string;
};
export type Event = {
  id: string;
  case_id: string;
  title: string;
  created_at: string;
  actor_id: string | null;
};
export type SMS = {
  id: string;
  case_id: string;
  body: string;
  status: string;
  automatic: boolean;
  created_at: string;
};
export type Person = {
  id: string;
  display_name: string;
  /** Peut recevoir une intervention : compte actif de mécanicien, carrossier ou peintre. */
  assignable?: boolean;
  /** Compte actif ; les autres restent connus pour l’historique. */
  active?: boolean;
  role?: Role | null;
  /** Spécialités, pour orienter l’affectation ; elles ne donnent aucun droit. */
  skills?: string[];
};
/** Comptes actifs, pour le responsable et l’équipe d’un dossier. */
export const activePeople = (people: Person[]) => people.filter((p) => p.active !== false);
/** Personnes proposées à l’affectation ; `keep` conserve la personne déjà affectée. */
export const assignablePeople = (people: Person[], keep?: string | null) =>
  people.filter((p) => p.assignable !== false || p.id === keep);
export type WorkshopData = {
  cases: Case[];
  tasks: Task[];
  notifications: Notice[];
  events: Event[];
  sms: SMS[];
  people: Person[];
  absences: Absence[];
  planning: PlanningSettings;
  categories: string[];
  /** Catégories autorisées avant l’accord sur le devis. */
  earlyCategories: string[];
};
type Row = Record<string, unknown>;
/** Lignes de la base (relations imbriquées) vers les types de l’écran. */
export function toTask(row: Row): Task {
  const { task_members, task_dependencies, ...rest } = row as Row & {
    task_members?: Task["members"];
    task_dependencies?: { depends_on: string }[];
  };
  return { ...taskDefaults, ...rest, members: task_members ?? [], depends_on: (task_dependencies ?? []).map((d) => d.depends_on) } as unknown as Task;
}
export function toCase(row: Row): Case {
  const { case_members, case_authorizations, ...rest } = row as Row & { case_members?: { person_id: string }[]; case_authorizations?: Authorization[] };
  return { ...rest, member_ids: (case_members ?? []).map((m) => m.person_id), authorizations: case_authorizations ?? [] } as unknown as Case;
}
/** Découpe une liste déjà triée en pages ; utilisé pour les historiques de la démonstration. */
export function pageOf<T>(rows: T[], page: number, size: number) {
  const from = (Math.max(1, Math.floor(page)) - 1) * size;
  return { rows: rows.slice(from, from + size), total: rows.length };
}
export const READY = "Prêt à restituer";
export const CONTROL = "En attente de contrôle qualité";
export const AT_WORKSHOP = "Présents à l’atelier";
export const caseStatuses = [
  "Devis à préparer", "Devis en préparation", "En attente d’acceptation", "Devis expiré", "Devis refusé", "Réception à planifier", "Réception planifiée",
  "Devis à régulariser", "En attente d’affectation", "À planifier", "En réparation", "En attente de pièces", "Bloqué", CONTROL, READY, "Restitué", "Classé sans suite",
];
export const NO_RECEPTION = "La réception du véhicule est impossible tant que le devis n’a pas été accepté par le client.";
/** Physiquement entré à l’atelier pour ce dossier, y compris s’il est déjà rendu. */
export const isReceived = (c: Pick<Case, "reception_origin">) => !!c.reception_origin;
/** Physiquement présent : reçu et pas encore rendu. */
export const isPresent = (c: Pick<Case, "reception_origin" | "returned_at">) => isReceived(c) && !c.returned_at;
/** Dossier ouvert, véhicule pas encore reçu. */
export const isExpected = (c: Pick<Case, "reception_origin" | "returned_at" | "closed_at">) => !isReceived(c) && !c.returned_at && !c.closed_at;
export const quoteAccepted = (c: Pick<Case, "quote_state">) => c.quote_state === "accepte";
const beforeReception: Record<QuoteState, string> = {
  aucun: "Devis à préparer", annule: "Devis à préparer", brouillon: "Devis en préparation", finalise: "Devis en préparation", envoye: "En attente d’acceptation", expire: "Devis expiré", refuse: "Devis refusé", accepte: "Réception à planifier",
};
/** Même définition que `case_status` dans la base. Tous les travaux finis, le véhicule n’est prêt qu’après un contrôle conforme. */
export function caseStatus(c: Case, tasks: Task[]): string {
  if (c.returned_at) return "Restitué";
  if (c.closed_at) return "Classé sans suite";
  if (!isReceived(c)) return quoteAccepted(c) && c.reception_confirmed_at ? "Réception planifiée" : beforeReception[c.quote_state ?? "aucun"];
  if (!c.quote_validated_at) return "Devis à régulariser";
  const ts = tasks.filter((t) => t.case_id === c.id);
  if (ts.some((t) => !t.before_quote) && ts.every((t) => t.status === "Terminée")) return c.quality_checked_at ? READY : CONTROL;
  if (ts.some((t) => t.status === "En attente de pièces")) return "En attente de pièces";
  if (ts.some((t) => t.status === "Bloquée")) return "Bloqué";
  if (ts.some((t) => t.status === "En cours de réparation" || (t.status === "Terminée" && !t.before_quote)))
    return "En réparation";
  const open = ts.filter((t) => t.status !== "Terminée");
  return !open.length || open.some((t) => !t.assignee_id) ? "En attente d’affectation" : "À planifier";
}
export function progress(c: Case, tasks: Task[]) {
  const ts = tasks.filter((t) => t.case_id === c.id);
  return { done: ts.filter((t) => t.status === "Terminée").length, total: ts.length };
}
export function smsBody(c: Case) {
  return `Bonjour ${c.client_name.split(" ")[0]}, votre ${c.brand} ${c.model} est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !`;
}
type ReadyEmailVehicle = Pick<Case, "client_name" | "plate" | "brand" | "model">;
export function readyEmailSubject(c: ReadyEmailVehicle, returned = false) {
  return returned
    ? `Votre ${c.brand} ${c.model} vous a été restitué`
    : `Votre ${c.brand} ${c.model} est prêt à être récupéré`;
}
export function readyEmailText(c: ReadyEmailVehicle, returned = false) {
  return `Bonjour ${c.client_name},\n\nVotre ${c.brand} ${c.model} (${c.plate}) ${returned ? "vous a bien été restitué par" : "est prêt à être récupéré à"} la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville.\n\nÀ bientôt !`;
}
export function smsStatusLabel(status: string) {
  if (status === "Test enregistré" || status === "SMS simulé") return "SMS simulé";
  if (status === "Numéro manquant") return "Numéro manquant · SMS simulé";
  return status;
}
export function demoAction(
  data: WorkshopData,
  action: string,
  id: string | null,
  p: Record<string, string>,
  now: string,
): WorkshopData {
  const d = structuredClone(data);
  if (action === "absence_save") {
    if (!p["person_id"] || !p["start_date"] || !p["end_date"]) throw Error("Absence incomplète");
    if (p["end_date"] < p["start_date"]) throw Error("La date de fin précède la date de début");
    d.absences.push({
      id: `absence-${now}`,
      person_id: p["person_id"],
      kind: p["kind"] || "Congé",
      start_date: p["start_date"],
      end_date: p["end_date"],
      note: p["note"] ?? "",
    });
    return d;
  }
  if (action === "absence_delete") {
    d.absences = d.absences.filter((a) => a.id !== id);
    return d;
  }
  if (action === "planning_settings") {
    const start = p["opening_start"] ?? "";
    const end = p["opening_end"] ?? "";
    if (!start || !end || end <= start) throw Error("Horaires d’ouverture invalides");
    const breakStart = p["break_start"] || null;
    const breakEnd = p["break_end"] || null;
    if (!breakStart !== !breakEnd || (breakStart && breakEnd && (breakEnd <= breakStart || breakStart < start || breakEnd > end)))
      throw Error("Pause invalide");
    d.planning = {
      opening_start: start,
      opening_end: end,
      break_start: breakStart,
      break_end: breakEnd,
      workstations: [...new Set((p["workstations"] ?? "").split("\n").map((x) => x.trim()).filter(Boolean))],
    };
    return d;
  }
  let c = d.cases.find((c) => c.id === id);
  let title = "";
  if (action === "part_notice") {
    if (!c) throw Error("Dossier introuvable");
    title = p["title"] ?? "Mise à jour d’une demande de pièce";
    d.notifications.unshift({
      id: `part-notice-${now}`,
      case_id: c.id,
      title,
      created_at: now,
      recipient_id: p["recipient_id"] || null,
      read_at: null,
    });
  }
  if (action === "create") {
    c = {
      id: `demo-${now}`,
      vehicle_id: p["vehicle_id"] || null,
      plate: (p["plate"] ?? "").toUpperCase(),
      brand: p["brand"] ?? "",
      model: p["model"] ?? "",
      mileage: Number(p["mileage"] ?? 0),
      entry_date: p["entry_date"] ?? now.slice(0, 10),
      client_name: p["client_name"] ?? "",
      phone: p["phone"] ?? "",
      reason: p["reason"] ?? "",
      notes: p["notes"] ?? "",
      quote_reference: "",
      quote_validated_at: null,
      quote_method: null,
      quote_validated_by: null,
      returned_at: null,
      quote_state: "aucun",
      reception_origin: "",
      created_at: now,
      ready_email_status: "",
      ready_email_recipient: "",
      ready_email_attempted_at: null,
      ready_email_sent_at: null,
      ready_email_provider_id: "",
      ready_email_error: "",
      ready_email_attempt_id: null,
    };
    d.cases.unshift(c);
    title = "Dossier créé · véhicule attendu";
  }
  if (action === "task_status") {
    const t = d.tasks.find((t) => t.id === id);
    if (!t) throw Error("Intervention introuvable");
    c = d.cases.find((c) => c.id === t.case_id);
    if (!c?.quote_validated_at) throw Error("Validez le devis avant les interventions");
    if (c.returned_at) throw Error("Dossier restitué");
    if (!isReceived(c) && ["En cours de réparation", "Terminée"].includes(p["status"] ?? "")) throw Error("Véhicule non réceptionné");
    if (!taskStatuses.includes(p["status"] as TaskStatus)) throw Error("Statut invalide");
    t.status = p["status"] as TaskStatus;
    t.part = p["part"] ?? t.part;
    t.delivery_date = p["delivery_date"] || null;
    t.notes = p["notes"] ?? t.notes;
    if (t.status === "Bloquée" && !p["block_reason"]?.trim()) throw Error("Indiquez le motif du blocage");
    t.block_reason = ["Bloquée", "En attente de pièces"].includes(t.status) ? (p["block_reason"] ?? "") : "";
    t.finished_at = t.status === "Terminée" ? now : null;
    if (t.status !== "Terminée") t.validated_at = null;
    title = `${t.title} · ${t.status}`;
    // Une intervention rouverte annule le contrôle qualité : il devra être refait.
    if (t.status !== "Terminée") c.quality_checked_at = null;
    if (["Terminée", "Bloquée", "En attente de pièces"].includes(t.status))
      d.notifications.unshift({
        id: `notice-${now}`,
        case_id: c.id,
        title,
        created_at: now,
        recipient_id: null,
        read_at: null,
      });
  }
  if (action === "task_edit") {
    const t = d.tasks.find((t) => t.id === id);
    if (!t) throw Error("Intervention introuvable");
    c = d.cases.find((c) => c.id === t.case_id);
    if (c?.returned_at) throw Error("Dossier restitué");
    t.assignee_id = p["assignee_id"] || null;
    t.description = p["description"] ?? t.description;
    title = `Affectation de l’intervention mise à jour · ${t.title}`;
    if (c)
      d.notifications.unshift({
        id: `assign-${now}`,
        case_id: c.id,
        title,
        created_at: now,
        recipient_id: t.assignee_id,
        read_at: null,
      });
  }
  if (action === "task_plan") {
    const t = d.tasks.find((t) => t.id === id);
    if (!t) throw Error("Intervention introuvable");
    c = d.cases.find((c) => c.id === t.case_id);
    if (!c || c.returned_at) throw Error("Dossier restitué");
    const before = { start: t.planned_start, assignee: t.assignee_id };
    if ("planned_start" in p) t.planned_start = p["planned_start"] || null;
    if (p["planned_minutes"]) {
      const minutes = Number(p["planned_minutes"]);
      if (!Number.isInteger(minutes) || minutes < 15 || minutes > 6000) throw Error("Durée prévue invalide");
      t.planned_minutes = minutes;
    }
    if ("assignee_id" in p) t.assignee_id = p["assignee_id"] || null;
    if ("workstation" in p) t.workstation = (p["workstation"] ?? "").trim().slice(0, 80);
    if ("urgent" in p) {
      t.urgent = p["urgent"] === "true";
      if (t.urgent !== (t.priority === "urgente")) t.priority = t.urgent ? "urgente" : "normale";
    }
    if ("expected_return_date" in p) c.expected_return_date = p["expected_return_date"] || null;
    title = t.planned_start
      ? `Intervention planifiée le ${new Date(t.planned_start).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${t.title}`
      : `Intervention retirée du planning · ${t.title}`;
    if (t.assignee_id && (before.start !== t.planned_start || before.assignee !== t.assignee_id))
      d.notifications.unshift({
        id: `plan-${now}`,
        case_id: c.id,
        title,
        created_at: now,
        recipient_id: t.assignee_id,
        read_at: null,
      });
  }
  if (!c) throw Error("Dossier introuvable");
  if (action === "link_vehicle") {
    if (c.vehicle_id && c.vehicle_id !== p["vehicle_id"])
      throw Error("Ce dossier est déjà rattaché");
    c.vehicle_id = p["vehicle_id"] || null;
    title = "Dossier rattaché à la fiche véhicule";
  }
  if (action === "case_edit") {
    if (c.returned_at) throw Error("Dossier restitué");
    c.client_name = p["client_name"] ?? c.client_name;
    c.phone = p["phone"] ?? c.phone;
    c.reason = p["reason"] ?? c.reason;
    c.notes = p["notes"] ?? c.notes;
    title = "Coordonnées et notes de réception mises à jour";
  }
  if (action === "quote") {
    // Accord, refus, annulation ou nouvelle version, reportés depuis les devis de la démonstration.
    const state = (p["state"] ?? "aucun") as QuoteState;
    c.quote_state = state;
    c.quote_reference = state === "accepte" ? (p["reference"] ?? "") : "";
    c.quote_validated_at = state === "accepte" ? now : null;
    c.quote_method = state === "accepte" ? (p["method"] ?? "Signature") : null;
    if (state !== "accepte") c.reception_confirmed_at = null;
    title = state === "accepte" ? `Devis ${p["reference"]} accepté par le client` : `Devis ${p["reference"]} · ${state}`;
    if (state === "accepte")
      d.notifications.unshift({ id: `quote-${now}`, case_id: c.id, title: `Devis ${p["reference"]} accepté · réception à planifier · ${c.plate}`, created_at: now, recipient_id: null, read_at: null });
  }
  if (action === "visit") {
    if (isReceived(c)) throw Error("Ce véhicule est déjà réceptionné pour ce dossier");
    if (p["kind"] === "estimation") c.estimate_at = p["at"] || null;
    else {
      if (p["confirm"] === "true" && !quoteAccepted(c)) throw Error(NO_RECEPTION);
      c.reception_at = p["at"] || null;
      c.reception_confirmed_at = p["confirm"] === "true" ? now : null;
    }
    title = "Rendez-vous mis à jour";
  }
  if (action === "receive") {
    if (isReceived(c)) throw Error("Ce véhicule est déjà réceptionné pour ce dossier");
    if (!quoteAccepted(c)) throw Error(NO_RECEPTION);
    Object.assign(c, { reception_origin: "devis", received_at: now, sent_to_workshop_at: now });
    title = `Véhicule réceptionné · devis ${c.quote_reference} accepté`;
  }
  if (action === "task_add") {
    if (!c.quote_validated_at) throw Error("Validez le devis avant les interventions");
    if (c.returned_at) throw Error("Dossier restitué");
    d.tasks.push({
      id: `task-${now}`,
      case_id: c.id,
      title: p["title"] ?? "",
      description: p["description"] ?? "",
      category: p["category"] ?? "Réparation carrosserie",
      assignee_id: p["assignee_id"] || null,
      status: "À faire",
      part: "",
      delivery_date: null,
      notes: "",
      planned_start: null,
      planned_minutes: 60,
      workstation: "",
      urgent: false,
      timer_started_at: null,
      worked_seconds: 0,
      ...taskDefaults,
    });
    title = `Intervention ajoutée · ${p["title"]}`;
    c.quality_checked_at = null;
    d.notifications.unshift({
      id: `assign-${now}`,
      case_id: c.id,
      title,
      created_at: now,
      recipient_id: p["assignee_id"] || null,
      read_at: null,
    });
  }
  if (action === "quality") {
    if (![CONTROL, READY].includes(caseStatus(c, d.tasks))) throw Error("Toutes les interventions doivent être terminées");
    if (c.quality_checked_at) throw Error("Le contrôle qualité est déjà validé");
    c.quality_checked_at = now;
    c.quality_checked_by = "demo";
    c.quality_notes = (p["notes"] ?? "").slice(0, 2000);
    title = "Contrôle qualité conforme · véhicule prêt à restituer";
    d.notifications.unshift({
      id: `quality-${now}`,
      case_id: c.id,
      title: `Contrôle qualité conforme · véhicule prêt à restituer · ${c.plate}`,
      created_at: now,
      recipient_id: null,
      read_at: null,
    });
  }
  if (action === "return") {
    if (!isReceived(c)) throw Error("Ce véhicule n’a pas été réceptionné");
    if (![CONTROL, READY].includes(caseStatus(c, d.tasks)) && !c.return_override_at)
      throw Error("Toutes les interventions doivent être terminées");
    if (!c.quality_checked_at && !c.return_override_at)
      throw Error("Le contrôle qualité doit être validé avant la restitution");
    c.returned_at = now;
    title = "Véhicule restitué au client";
  }
  if (action === "sms_retry") {
    if (!["Prêt à restituer", "Restitué"].includes(caseStatus(c, d.tasks)))
      throw Error("Véhicule non prêt");
    d.sms.unshift({
      id: `sms-${now}`,
      case_id: c.id,
      body: smsBody(c),
      status: c.phone ? "Test enregistré" : "Numéro manquant",
      automatic: false,
      created_at: now,
    });
    title = "Relance SMS manuelle · mode test";
  }
  if (
    action === "quality" &&
    !d.sms.some((s) => s.case_id === c?.id && s.automatic)
  ) {
    d.sms.unshift({
      id: `sms-${now}`,
      case_id: c.id,
      body: smsBody(c),
      status: c.phone ? "Test enregistré" : "Numéro manquant",
      automatic: true,
      created_at: now,
    });
  }
  d.events.unshift({ id: `event-${now}`, case_id: c.id, title, created_at: now, actor_id: null });
  return d;
}
// Créneaux fictifs de la démonstration : [jour de la semaine (0 = lundi), heure, durée en minutes, poste].
const demoSlots: Record<string, [number, string, number, string]> = {
  "t-0-1": [0, "08:00", 120, "Poste carrosserie"],
  "t-0-2": [1, "08:00", 180, "Cabine de peinture"],
  "t-1-1": [0, "09:00", 60, "Pont 1"],
  "t-1-2": [2, "10:00", 90, "Pont 1"],
  "t-2-1": [0, "14:00", 120, ""],
  "t-2-2": [1, "14:00", 60, ""],
  "t-4-1": [2, "08:00", 180, "Poste carrosserie"],
  "t-5-1": [3, "09:00", 90, ""],
  "t-5-2": [3, "11:00", 60, ""],
  "t-6-1": [1, "09:00", 60, "Pont 2"],
};
function demoWeekStart(now: Date) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekday = d.getDay();
  // Le week-end, la démonstration présente la semaine qui commence.
  d.setDate(d.getDate() + (weekday === 0 ? 1 : weekday === 6 ? 2 : 1 - weekday));
  return d;
}
function demoPlan(id: string, status: TaskStatus, monday: Date) {
  const slot = demoSlots[id];
  if (!slot)
    return { planned_start: null, planned_minutes: 90, workstation: "", urgent: id === "t-4-2", timer_started_at: null, worked_seconds: status === "En cours de réparation" ? 1800 : 0 };
  const [h, m] = slot[1].split(":");
  const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + slot[0], Number(h), Number(m));
  return {
    planned_start: start.toISOString(),
    planned_minutes: slot[2],
    workstation: slot[3],
    urgent: false,
    timer_started_at: null,
    worked_seconds: status === "Terminée" ? Math.round(slot[2] * 54) : status === "En cours de réparation" ? 1800 : 0,
  };
}
export function makeDemo(now: Date = new Date()): WorkshopData {
  const monday = demoWeekStart(now);
  const friday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4);
  const fridayKey = `${friday.getFullYear()}-${String(friday.getMonth() + 1).padStart(2, "0")}-${String(friday.getDate()).padStart(2, "0")}`;
  const names = [
    ["AB-123-CD", "Peugeot", "308", "Thomas Martin", "Réparation carrosserie", "En cours de réparation"],
    ["GH-456-JK", "Renault", "Clio V", "Sophie Bernard", "Intervention mécanique", "En attente de pièces"],
    ["LM-789-NP", "Volkswagen", "Golf VII", "Julien Dubois", "Pare-brise", "Terminée"],
    ["QR-234-ST", "Citroën", "C3", "Marie Lefebvre", "Réparation carrosserie", "À faire"],
    ["UV-567-WX", "Audi", "A3 Sportback", "Pierre Moreau", "Réparation carrosserie", "En cours de réparation"],
    ["YZ-890-AB", "Toyota", "Yaris", "Émilie Laurent", "Pare-brise", "Terminée"],
    ["CD-345-EF", "BMW", "Série 1", "Antoine Petit", "Intervention mécanique", "En attente de pièces"],
    ["GH-678-IJ", "Dacia", "Duster", "Isabelle Leroy", "Réparation carrosserie", "À faire"],
  ];
  const cases: Case[] = names.map((n, i) => ({
    id: `demo-${i}`,
    vehicle_id: `vehicle-${i}`,
    plate: n[0] ?? "",
    brand: n[1] ?? "",
    model: n[2] ?? "",
    client_name: n[3] ?? "",
    phone: "06 12 34 56 78",
    mileage: 42100 + i * 8700,
    entry_date: `2026-12-${String(10 - (i % 5)).padStart(2, "0")}`,
    reason:
      i === 1
        ? "Bruit au freinage et remplacement des plaquettes avant"
        : "Remise en état et contrôle du véhicule",
    notes: "Le client souhaite être prévenu avant la restitution.",
    quote_reference: `DEV-2026-${142 + i}`,
    quote_validated_at: i === 3 || i === 7 ? null : "2026-12-08T09:00:00Z",
    quote_method: "Signature",
    quote_validated_by: null,
    // Citroën et Dacia : devis attendu ou accepté, véhicules pas encore à l’atelier.
    quote_state: i === 3 ? "brouillon" : i === 7 ? "envoye" : "accepte",
    reception_origin: i === 3 || i === 7 ? "" : "devis",
    received_at: i === 3 || i === 7 ? null : "2026-12-08T10:00:00Z",
    returned_at: null,
    created_at: "2026-12-08T09:00:00Z",
    ready_email_status: "",
    ready_email_recipient: "",
    ready_email_attempted_at: null,
    ready_email_sent_at: null,
    ready_email_provider_id: "",
    ready_email_error: "",
    ready_email_attempt_id: null,
    // Golf : contrôle à faire ; Yaris : contrôlée, prête à partir
    quality_checked_at: i === 5 ? "2026-12-10T08:00:00Z" : null,
  }));
  const tasks: Task[] = cases
    .filter((c) => c.quote_validated_at)
    .flatMap((c) => {
      const i = Number(c.id.split("-")[1]);
      const n = names[i];
      const category = n?.[4] ?? "Réparation carrosserie";
      return [
        {
          id: `t-${i}-1`,
          case_id: c.id,
          title:
            category === "Intervention mécanique"
              ? "Diagnostic et contrôle du freinage"
              : category === "Pare-brise"
                ? "Remplacement du pare-brise"
                : "Redressage et préparation de l’aile",
          description: "Effectuer l’intervention puis vérifier la conformité.",
          category,
          assignee_id: i % 2 ? "person-2" : "person-1",
          status: "Terminée" as TaskStatus,
          part: "",
          delivery_date: null,
          notes: "",
          ...taskDefaults,
          ...demoPlan(`t-${i}-1`, "Terminée", monday),
        },
        {
          id: `t-${i}-2`,
          case_id: c.id,
          title:
            category === "Intervention mécanique"
              ? "Remplacement des plaquettes avant"
              : category === "Pare-brise"
                ? "Recalibrage de la caméra"
                : "Peinture et finition",
          description: "Contrôle final et nettoyage de la zone d’intervention.",
          category: category === "Réparation carrosserie" ? "Peinture" : category,
          assignee_id: i % 2 ? "person-2" : "person-1",
          status: (n?.[5] ?? "À faire") as TaskStatus,
          part: category === "Intervention mécanique" ? "Jeu de plaquettes avant" : "",
          delivery_date: category === "Intervention mécanique" ? "2026-12-11" : null,
          notes: "",
          ...taskDefaults,
          ...demoPlan(`t-${i}-2`, (n?.[5] ?? "À faire") as TaskStatus, monday),
        },
      ];
    });
  return {
    cases,
    tasks,
    people: [
      { id: "person-1", display_name: "Lucas Delattre" },
      { id: "person-2", display_name: "Mehdi Benali" },
      { id: "person-3", display_name: "Camille Durand" },
    ],
    events: [],
    categories: [...taskCategories],
    earlyCategories: ["Diagnostic", "Démontage"],
    absences: [
      { id: "absence-demo", person_id: "person-2", kind: "Congé", start_date: fridayKey, end_date: fridayKey, note: "Congé posé" },
    ],
    planning: {
      opening_start: "08:00",
      opening_end: "18:00",
      break_start: "12:00",
      break_end: "13:00",
      workstations: ["Pont 1", "Pont 2", "Cabine de peinture", "Poste carrosserie"],
    },
    sms: cases
      .filter((c) => caseStatus(c, tasks) === "Prêt à restituer")
      .map((c) => ({
        id: `sms-${c.id}`,
        case_id: c.id,
        body: smsBody(c),
        status: "Test enregistré",
        automatic: true,
        created_at: "2026-12-10T08:45:00Z",
      })),
    notifications: [
      {
        id: "n1",
        case_id: "demo-2",
        title: "Volkswagen Golf VII · contrôle qualité à faire",
        created_at: "2026-12-10T08:45:00Z",
        recipient_id: null,
        read_at: null,
      },
      {
        id: "n2",
        case_id: "demo-1",
        title: "Renault Clio V · en attente de plaquettes",
        created_at: "2026-12-10T08:20:00Z",
        recipient_id: null,
        read_at: null,
      },
      {
        id: "n3",
        case_id: "demo-5",
        title: "Toyota Yaris prête à restituer",
        created_at: "2026-12-10T08:05:00Z",
        recipient_id: null,
        read_at: null,
      },
    ],
  };
}
