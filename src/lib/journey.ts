import { workersOf } from "./planning";
import { isBilling, isLead, isSupervisor } from "./roles";
import { caseStatus, CONTROL, READY, type Case, type Role, type Task } from "./workshop";

/** Faits lus par la base (`case_facts`) ; jamais enregistrés, toujours recalculés. */
export type Facts = {
  reception: "aucun" | "brouillon" | "signe" | "dispense";
  exit: "aucun" | "brouillon" | "signe";
  quote: { id?: string; number?: string; status: string } | null;
  declined: boolean;
  parts: { to_validate: number; to_order: number; waiting: number; available: number };
  /** Absent pour un technicien. */
  billing: { invoices: number; to_invoice: boolean; unpaid: boolean; insurance_pending: boolean; drafts: number; confirmed: boolean } | null;
};
export const caseTabs = [
  ["synthese", "Synthèse"],
  ["reception", "Réception"],
  ["devis", "Diagnostic et devis"],
  ["interventions", "Interventions et équipe"],
  ["planning", "Planning"],
  ["pieces", "Pièces"],
  ["controle", "Contrôle qualité"],
  ["facturation", "Facturation et règlement"],
  ["livraison", "Livraison"],
  ["documents", "Documents et historique"],
] as const;
export type CaseTab = (typeof caseTabs)[number][0];

export type StepState = "fait" | "en-cours" | "bloque" | "a-venir" | "facultatif";
export type Step = { key: string; label: string; state: StepState; note: string; tab: CaseTab };
export type Need = "accueil" | "encadrement" | "administratif" | "technicien";
export const needLabels: Record<Need, string> = {
  accueil: "Accueil ou encadrement",
  encadrement: "Chef d’atelier ou administrateur",
  administratif: "Service administratif ou administrateur",
  technicien: "Technicien affecté",
};
export type NextAction = {
  key:
    | "etat-des-lieux" | "transmettre" | "affecter" | "travaux" | "devis" | "envoyer" | "accord" | "creer" | "planifier"
    | "valider-pieces" | "commander" | "receptionner" | "debloquer" | "controle" | "facture" | "reglement" | "restituer" | "cloturer";
  label: string;
  why: string;
  need: Need;
  tab: CaseTab;
  /** Personnes déjà désignées pour cette action. */
  people: string[];
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function canDo(need: Need, role: Role | null | undefined, me: string | undefined, people: string[]) {
  if (need === "administratif") return isBilling(role);
  if (need === "accueil") return isSupervisor(role);
  if (need === "encadrement") return isLead(role);
  return isLead(role) || (!!me && people.includes(me));
}

/** Avancement, blocages et prochaine action d’un dossier, déduits des données réelles. */
export function journey(c: Case, allTasks: Task[], f: Facts) {
  const tasks = allTasks.filter((t) => t.case_id === c.id);
  const early = tasks.filter((t) => t.before_quote);
  const repairs = tasks.filter((t) => !t.before_quote);
  const open = tasks.filter((t) => t.status !== "Terminée");
  const openEarly = early.filter((t) => t.status !== "Terminée");
  const openRepairs = repairs.filter((t) => t.status !== "Terminée");
  const waitingParts = open.filter((t) => t.status === "En attente de pièces");
  const stuck = open.filter((t) => t.status === "Bloquée");
  const running = open.filter((t) => t.status === "En cours de réparation");
  const status = caseStatus(c, allTasks);
  const received = f.reception === "signe" || f.reception === "dispense";
  const validated = !!c.quote_validated_at;
  const returned = !!c.returned_at;
  const workDone = status === CONTROL || status === READY;
  const unassigned = openRepairs.filter((t) => !workersOf(t).length);
  const started = (t: Task) => t.status !== "À faire";
  const unplanned = openRepairs.filter((t) => !t.planned_start && !started(t));
  const billing = f.billing;
  const billed = !!billing && !billing.to_invoice && billing.invoices > 0;

  const step = (key: string, label: string, tab: CaseTab, state: StepState, note = ""): Step => ({ key, label, tab, state, note });
  const steps: Step[] = [
    step("reception", "Réception", "reception", received && c.sent_to_workshop_at ? "fait" : returned ? "facultatif" : "en-cours",
      f.reception === "signe" ? (c.sent_to_workshop_at ? "État des lieux signé" : "À transmettre à l’atelier") : f.reception === "dispense" ? "Sans état des lieux" : f.reception === "brouillon" ? "État des lieux commencé" : "État des lieux à faire"),
    step("diagnostic", "Diagnostic", "devis", openEarly.length ? (openEarly.some((t) => ["Bloquée", "En attente de pièces"].includes(t.status)) ? "bloque" : "en-cours") : early.length ? "fait" : "facultatif",
      openEarly.length ? `${early.length - openEarly.length} / ${early.length} terminé` : early.length ? "Terminé" : "Facultatif"),
    step("devis", "Devis", "devis", validated ? "fait" : f.declined ? "bloque" : f.quote || received ? "en-cours" : "a-venir",
      validated ? (c.quote_reference ? `Accepté · ${c.quote_reference}` : "Accepté") : f.declined ? "Refusé par le client" : f.quote?.status === "Envoyé" ? "Attente du client" : f.quote ? "Brouillon" : "À préparer"),
    step("planification", "Planification", "interventions", !validated ? "a-venir" : !repairs.length || unassigned.length || unplanned.length ? "en-cours" : "fait",
      !validated ? "" : !repairs.length ? "Interventions à créer" : unassigned.length ? `${unassigned.length} à affecter` : unplanned.length ? `${unplanned.length} à planifier` : "Équipe et dates fixées"),
    step("travaux", "Travaux", "interventions", workDone || (returned && repairs.length > 0) ? "fait" : openRepairs.some((t) => ["Bloquée", "En attente de pièces"].includes(t.status)) ? "bloque" : repairs.some(started) ? "en-cours" : "a-venir",
      repairs.length ? `${repairs.length - openRepairs.length} / ${plural(repairs.length, "intervention")}` : ""),
    step("controle", "Contrôle qualité", "controle", c.quality_checked_at && !open.length ? "fait" : status === CONTROL ? "en-cours" : "a-venir", c.quality_checked_at && !open.length ? "Conforme" : status === CONTROL ? "À réaliser" : ""),
    step("facturation", "Facturation", "facturation", !billing || (!billing.invoices && !validated) ? "a-venir" : billed && !billing.unpaid ? "fait" : billing.invoices || billing.drafts || workDone || returned ? "en-cours" : "a-venir",
      !billing ? "" : billing.to_invoice ? (billing.invoices ? "Reste à facturer" : validated ? "À facturer" : "") : billing.unpaid ? "Reste à régler" : billing.insurance_pending ? "Assurance en attente" : billing.invoices ? "Réglée" : ""),
    step("livraison", "Livraison", "livraison", returned ? "fait" : status === READY || c.return_override_at || (f.declined && !open.length) ? "en-cours" : "a-venir", returned ? "Véhicule rendu" : status === READY ? "Prêt à restituer" : ""),
  ];

  const blockers: string[] = [
    ...(f.declined ? ["Devis refusé par le client : aucune réparation possible"] : []),
    ...waitingParts.map((t) => `${t.title} : pièce attendue${t.part ? ` (${t.part})` : ""}`),
    ...stuck.map((t) => `${t.title} : ${t.block_reason || "intervention bloquée"}`),
  ];

  const people = (list: Task[]) => [...new Set(list.flatMap((t) => workersOf(t)))];
  const act = (key: NextAction["key"], label: string, need: Need, tab: CaseTab, why = "", who: string[] = []): NextAction => ({ key, label, need, tab, why, people: who });
  const manager = c.manager_id ? [c.manager_id] : [];
  const billingAction = !billing || billing.confirmed ? null
    : billing.to_invoice ? act("facture", "Émettre la facture", "administratif", "facturation", billing.drafts ? "Une facture brouillon est prête à être émise" : "Les travaux sont terminés")
    : billing.unpaid ? act("reglement", "Enregistrer le règlement", "administratif", "facturation", "Il reste une somme due par le client") : null;

  const next = ((): NextAction | null => {
    if (returned) {
      if (c.closed_at || !billing) return null;
      if (billing.to_invoice) return act("facture", "Émettre la facture", "administratif", "facturation", "Le véhicule est rendu, la facture reste à émettre");
      if (billing.unpaid) return act("reglement", "Enregistrer le règlement", "administratif", "facturation", "Le véhicule est rendu, il reste une somme due");
      if (billing.insurance_pending) return act("reglement", "Enregistrer le règlement de l’assurance", "administratif", "facturation", "Le véhicule est rendu, la part de l’assurance est attendue");
      return act("cloturer", "Clôturer le dossier", "administratif", "facturation", "Véhicule rendu, tout est réglé");
    }
    if (!received) return act("etat-des-lieux", f.reception === "brouillon" ? "Terminer l’état des lieux" : "Réaliser l’état des lieux", "accueil", "reception", "Obligatoire avant le début des travaux");
    if (!c.sent_to_workshop_at) return act("transmettre", "Transmettre à l’atelier", "accueil", "reception", "La réception est signée");
    if (c.return_override_at) return act("restituer", "Restituer le véhicule", "accueil", "livraison", "Restitution autorisée par dérogation");
    const pieces = waitingParts.length > 0;
    if (pieces && f.parts.to_validate) return act("valider-pieces", "Valider la demande de pièce", "accueil", "pieces", plural(f.parts.to_validate, "demande en attente", "demandes en attente"));
    if (pieces && f.parts.to_order) return act("commander", "Commander la pièce", "accueil", "pieces", plural(f.parts.to_order, "pièce à commander", "pièces à commander"));
    if (openEarly.some((t) => !workersOf(t).length)) return act("affecter", "Affecter le diagnostic", "encadrement", "interventions", "Le client a donné son accord", manager);
    if (!running.length && stuck.length) return act("debloquer", "Débloquer l’intervention", "encadrement", "interventions", stuck[0]!.block_reason || stuck[0]!.title, manager);
    if (openEarly.length) return act("travaux", "Terminer le diagnostic", "technicien", "interventions", openEarly.map((t) => t.title).join(", "), people(openEarly));
    if (f.declined) return act("restituer", "Restituer le véhicule", "accueil", "livraison", "Devis refusé : le véhicule est rendu sans réparation");
    if (!validated) {
      if (!f.quote || f.quote.status === "Refusé") return act("devis", "Préparer le devis", "administratif", "devis", early.length ? "Diagnostic terminé" : "Le véhicule est réceptionné");
      return f.quote.status === "Envoyé" ? act("accord", "Enregistrer l’accord client", "administratif", "devis", "Devis envoyé, réponse attendue") : act("envoyer", "Envoyer le devis au client", "administratif", "devis", "Un devis brouillon est prêt");
    }
    if (!repairs.length) return act("creer", "Créer les interventions", "encadrement", "interventions", "Le devis est accepté", manager);
    if (unassigned.length) return act("affecter", "Affecter les interventions", "encadrement", "interventions", `${plural(unassigned.length, "intervention")} sans technicien`, manager);
    if (pieces && !running.length) return act("receptionner", "Réceptionner les pièces", "accueil", "pieces", waitingParts.map((t) => t.part || t.title).join(", "));
    if (!running.length && unplanned.length) return act("planifier", "Planifier les interventions", "accueil", "planning", `${plural(unplanned.length, "intervention")} sans date`, manager);
    if (open.length) return act("travaux", "Terminer les travaux", "technicien", "interventions", open.map((t) => t.title).join(", "), people(running.length ? running : openRepairs));
    if (status === CONTROL) return act("controle", "Réaliser le contrôle qualité", "encadrement", "controle", "Le client sera prévenu après un contrôle conforme", manager);
    return billingAction ?? act("restituer", "Restituer le véhicule", "accueil", "livraison", "État des lieux de sortie et signature du client");
  })();
  const total = steps.filter((s) => s.state !== "facultatif");
  return { status, steps, blockers, next, percent: Math.round((total.filter((s) => s.state === "fait").length / total.length) * 100) };
}
export type Journey = ReturnType<typeof journey>;

/** Démonstration : aucun état des lieux ni facturation réels. */
export const demoFacts = (c: Case): Facts => ({
  reception: "signe",
  exit: c.returned_at ? "signe" : "aucun",
  quote: { status: c.quote_validated_at ? "Accepté" : "Envoyé" },
  declined: false,
  parts: { to_validate: 0, to_order: 0, waiting: 0, available: 0 },
  billing: { invoices: 1, to_invoice: false, unpaid: false, insurance_pending: false, drafts: 0, confirmed: false },
});
