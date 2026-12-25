import { z } from "zod";

/** Situation de facturation d’un dossier, calculée par la base (`case_billing`). Le chef d’atelier la reçoit sans montants. */
const amount = z.coerce.number().default(0);
export const billingSchema = z.object({
  amounts: z.boolean(),
  invoices: z.coerce.number(),
  missing: z.boolean(),
  anomaly: z.boolean(),
  confirmed: z.boolean(),
  confirmation: z.object({ reason: z.string(), actor_id: z.string().nullable(), created_at: z.string() }).nullable(),
  invoiced: amount,
  covered: amount,
  paid: amount,
  customer_due: amount,
  insurance_due: amount,
  uninvoiced: amount,
  drafts: amount,
  to_invoice: z.boolean().optional(),
  unpaid: z.boolean().optional(),
  insurance_pending: z.boolean().optional(),
});
export type Billing = z.infer<typeof billingSchema>;

const money = (n: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n);

/** Points à régler avant de rendre le véhicule, en clair. Les montants manquent pour le chef d’atelier. */
export function billingIssues(b: Billing): string[] {
  const out: string[] = [];
  if (b.missing) out.push(b.drafts > 0 ? "Facture en brouillon, non émise" : "Facture non émise");
  else if (b.amounts ? b.uninvoiced > 0 : b.to_invoice) out.push(b.amounts ? `Devis accepté non facturé : ${money(b.uninvoiced)}` : "Devis accepté non facturé");
  if (b.amounts ? b.customer_due > 0 : b.unpaid) out.push(b.amounts ? `Reste dû par le client : ${money(b.customer_due)}` : "Reste dû par le client");
  return out;
}
/** Part de l’assurance encore attendue : une information, pas une anomalie. */
export const insuranceNote = (b: Billing) =>
  b.amounts ? (b.insurance_due > 0 ? `Prise en charge assurance attendue : ${money(b.insurance_due)}` : "") : b.insurance_pending ? "Prise en charge assurance attendue" : "";
