import { plateKey, type Customer, type Registry, type Vehicle } from "./registry";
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
    open: cases.filter((c) => !c.returned_at && plateKey(c.plate) === key),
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
/** Fiches qui ressemblent à un nouveau client : même e-mail, même téléphone ou même nom. */
export function similarCustomers(input: { name: string; phone: string; email: string }, customers: Customer[]) {
  const name = plain(input.name).split(/\s+/).sort().join(" ");
  const phone = digits(input.phone);
  const email = plain(input.email);
  return customers.filter(
    (c) =>
      (email.length > 3 && plain(c.email) === email) ||
      (phone.length >= 9 && digits(c.phone) === phone) ||
      (name.length > 3 && plain(c.name).split(/\s+/).sort().join(" ") === name),
  );
}

/** Où en est la réception d’un dossier ; `signed` et `draft` viennent des états des lieux. */
export type ReceptionStage = "a-commencer" | "en-cours" | "a-transmettre" | "terminee";
export function receptionStage(c: Pick<Case, "sent_to_workshop_at" | "reception_waived_at">, signed: boolean, draft: boolean): ReceptionStage {
  if (c.sent_to_workshop_at && (signed || c.reception_waived_at)) return "terminee";
  if (signed || c.reception_waived_at) return "a-transmettre";
  return draft ? "en-cours" : "a-commencer";
}
export const stageLabels: Record<ReceptionStage, string> = {
  "a-commencer": "État des lieux à faire",
  "en-cours": "État des lieux commencé",
  "a-transmettre": "À transmettre à l’atelier",
  terminee: "Réception terminée",
};
