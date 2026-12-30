import { plateKey, type Customer, type Registry, type Vehicle } from "./registry";
import { siretOk } from "./quality";
import type { Case } from "./workshop";

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const digits = (s: string) => s.replace(/\D/g, "").replace(/^33/, "0");

/** Ce que l’on sait déjà d’une plaque : fiche véhicule, propriétaire et dossiers encore ouverts. */
export function lookupPlate(plate: string, registry: Registry, cases: Case[]) {
  const key = plateKey(plate);
  if (key.length < 4) return null;
  const vehicle: Vehicle | undefined = registry.vehicles.find((v) => plateKey(v.plate) === key);
  return {
    vehicle,
    owner: vehicle && registry.customers.find((c) => c.id === vehicle.customer_id),
    open: cases.filter((c) => !c.returned_at && !c.closed_at && plateKey(c.plate) === key),
    past: cases.filter((c) => c.returned_at && plateKey(c.plate) === key).length,
  };
}
/** Clients dont le nom, l’entreprise, le téléphone ou l’e-mail contiennent la recherche. */
export function searchCustomers(query: string, customers: Customer[], limit = 6) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const number = digits(query);
  if (!words.length) return [];
  return customers
    .filter((c) => {
      const text = plain(`${c.name} ${c.company} ${c.email}`);
      return words.every((x) => text.includes(x)) || (number.length >= 4 && digits(c.phone).includes(number));
    })
    .slice(0, limit);
}
/** Fiches qui ressemblent à un nouveau client : même e-mail, même téléphone, même SIRET ou même nom. */
export function similarCustomers(input: { name: string; phone: string; email: string; siret?: string }, customers: Customer[]) {
  const name = plain(input.name).split(/\s+/).sort().join(" ");
  const phone = digits(input.phone);
  const email = plain(input.email);
  return customers.filter(
    (c) =>
      (email.length > 3 && plain(c.email) === email) ||
      (!!input.siret && siretOk(input.siret) && c.siret.replace(/\s/g, "") === input.siret.replace(/\s/g, "")) ||
      (phone.length >= 9 && digits(c.phone) === phone) ||
      (name.length > 3 && plain(c.name).split(/\s+/).sort().join(" ") === name),
  );
}

/** Où en est la réception d’un dossier ouvert ; le devis accepté passe avant tout. */
export type ReceptionStage = "devis" | "a-planifier" | "a-recevoir" | "en-cours" | "a-transmettre" | "terminee";
export function receptionStage(c: Pick<Case, "reception_origin" | "quote_state" | "reception_at" | "reception_confirmed_at" | "sent_to_workshop_at">, draft: boolean): ReceptionStage {
  if (c.reception_origin) return c.sent_to_workshop_at ? "terminee" : "a-transmettre";
  if (c.quote_state !== "accepte") return "devis";
  if (draft) return "en-cours";
  return c.reception_confirmed_at ? "a-recevoir" : "a-planifier";
}
export const stageLabels: Record<ReceptionStage, string> = {
  devis: "Devis non accepté",
  "a-planifier": "Réception à planifier",
  "a-recevoir": "Réception planifiée",
  "en-cours": "État des lieux commencé",
  "a-transmettre": "À transmettre à l’atelier",
  terminee: "Réception terminée",
};
/** Rendez-vous de réception : confirmé, simple créneau provisoire, ou bloqué parce que le devis n’est plus valable. */
export function receptionSlot(c: Pick<Case, "reception_at" | "reception_confirmed_at" | "quote_state">): "aucun" | "confirme" | "provisoire" | "bloque" {
  if (!c.reception_at) return "aucun";
  if (["refuse", "annule", "expire"].includes(c.quote_state ?? "")) return "bloque";
  return c.reception_confirmed_at && c.quote_state === "accepte" ? "confirme" : "provisoire";
}
export const quoteStateLabels: Record<NonNullable<Case["quote_state"]>, string> = {
  aucun: "Aucun devis", brouillon: "En préparation", finalise: "Finalisé, à envoyer", envoye: "Envoyé, réponse attendue", expire: "Expiré", refuse: "Refusé par le client", annule: "Annulé", accepte: "Accepté",
};
