import { z } from "zod";
import { eur } from "./parts";

export const deliverySchema = z.array(z.object({
  id: z.string(), plate: z.string(), brand: z.string(), model: z.string(), client: z.string(), returned_at: z.string().nullable(), expected: z.string().nullable(),
  group: z.enum(["controle", "pret", "restitue"]), tasks: z.number(), done: z.number(), quality_at: z.string().nullable(), declined: z.boolean(), override: z.boolean(),
  email: z.string(), entry: z.boolean(), exit: z.enum(["aucun", "brouillon", "signe"]), invoices: z.number(), to_invoice: z.boolean(), unpaid: z.boolean(),
  insured: z.boolean(), insurance_pending: z.boolean(), confirmed: z.boolean(), customer_due: z.number().nullable(), insurance_due: z.number().nullable(),
}));
export type Delivery = z.infer<typeof deliverySchema>[number];
export type Fact = { label: string; value: string; state: "ok" | "todo" | "na" };
export const deliveryGroups = { controle: "À contrôler", pret: "Prêts à restituer", restitue: "Restitués, à clôturer" } as const;

/** Tout ce qui compte avant de rendre un véhicule puis de clôturer son dossier. */
export function deliveryFacts(d: Delivery): Fact[] {
  const fact = (label: string, value: string, state: Fact["state"]): Fact => ({ label, value, state });
  const due = (amount: number | null, text: string) => (amount === null ? text : `${text} : ${eur(amount)}`);
  return [
    d.declined ? fact("Travaux", "Devis refusé", "na") : fact("Travaux", `${d.done} / ${d.tasks} terminés`, d.done === d.tasks ? "ok" : "todo"),
    d.quality_at ? fact("Contrôle qualité", "Conforme", "ok") : d.declined ? fact("Contrôle qualité", "Sans objet", "na") : d.override ? fact("Contrôle qualité", "Dérogation", "na") : fact("Contrôle qualité", "À faire", "todo"),
    d.email === "Envoyé" ? fact("Client", "Prévenu par e-mail", "ok") : d.returned_at ? fact("Client", "Non prévenu par e-mail", "na") : fact("Client", d.quality_at ? "À prévenir" : "Après le contrôle", d.quality_at ? "todo" : "na"),
    d.to_invoice ? fact("Facture", d.invoices ? "Reste à facturer" : "À émettre", "todo") : d.invoices ? fact("Facture", "Émise", "ok") : fact("Facture", "Aucune", "na"),
    d.unpaid ? fact("Règlement client", due(d.customer_due, "Reste à payer"), "todo") : d.to_invoice || !d.invoices ? fact("Règlement client", "—", "na") : fact("Règlement client", "Réglé", "ok"),
    !d.insured ? fact("Assurance", "Non concernée", "na") : d.insurance_pending ? fact("Assurance", due(d.insurance_due, "Attendu"), "todo") : fact("Assurance", "Réglée", "ok"),
    fact("État des lieux de sortie", d.exit === "signe" ? "Fait" : d.exit === "brouillon" ? "Commencé" : d.returned_at ? "Non réalisé" : "À faire", d.exit === "signe" ? "ok" : d.returned_at ? "na" : "todo"),
    fact("Signature du client", d.exit === "signe" ? "Recueillie" : d.returned_at ? "Aucune" : "À recueillir", d.exit === "signe" ? "ok" : d.returned_at ? "na" : "todo"),
  ];
}
/** Clôture simple : plus rien à facturer ni à encaisser, assurance comprise. */
export const settled = (d: Pick<Delivery, "to_invoice" | "unpaid" | "insurance_pending">) => !d.to_invoice && !d.unpaid && !d.insurance_pending;
