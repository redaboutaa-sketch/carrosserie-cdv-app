import { z } from "zod";
import type { Case } from "./workshop";
import { cleanVin, emailOk, isPlaceholder, personNameOk, phoneE164, plateFormat, plateKinds, siretOk, vinOk } from "./quality";
export const customerKinds = ["Particulier", "Professionnel", "Flotte", "Assurance"] as const;
export const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
const text = (max: number) => z.string().trim().max(max).default("");
export const billingSchema = z.object({ name: text(200), address: text(500), address_extra: text(200), postal_code: text(20), city: text(200), country: text(2) });
export const customerSchema = z.object({
  kind: z.enum(customerKinds),
  first_name: text(100),
  last_name: text(100),
  /** Nom affiché, calculé par la base ; seule une ancienne fiche peut n’avoir que lui. */
  name: text(200),
  email: text(254).transform((v) => v.toLowerCase()),
  phone: text(30),
  address: text(500),
  address_extra: text(200),
  postal_code: text(20),
  city: text(200),
  country: text(2),
  company: text(200),
  siret: text(30).transform((v) => v.replace(/\s/g, "")),
  vat_number: text(20).transform((v) => v.replace(/\s/g, "").toUpperCase()),
  billing_address: billingSchema.nullable().default(null),
  notes: z.string().max(5000).default(""),
  /** Motif demandé quand une autre fiche a le même téléphone, e-mail ou SIRET. */
  duplicate_reason: z.string().max(300).optional(),
});
export const vehicleSchema = z.object({
  customer_id: z.string().default(""),
  plate: text(20),
  plate_kind: z.enum(Object.keys(plateKinds) as [keyof typeof plateKinds]).default(""),
  plate_note: text(500),
  vin: text(40).transform(cleanVin),
  vin_note: text(500),
  brand: text(100),
  model: text(100),
  engine: text(200),
  energy: text(40),
  color: text(60),
  paint_code: text(40),
  mileage: z.coerce.number().int().min(0, "Le kilométrage ne peut pas être négatif").max(9999999, "Kilométrage invalide").default(0),
  first_registration: z.string().nullable().default("").transform((v) => v ?? ""),
  notes: z.string().max(5000).default(""),
  change_owner: z.boolean().optional(),
  mileage_reason: z.string().max(200).optional(),
});
export type CustomerForm = z.input<typeof customerSchema>;
export type VehicleForm = z.input<typeof vehicleSchema>;
export type CustomerInput = z.output<typeof customerSchema>;
export type VehicleInput = z.output<typeof vehicleSchema>;
export type Customer = CustomerInput & { id: string; email_rejected_at?: string | null; merged_into?: string | null; updated_at?: string };
export type Vehicle = Omit<VehicleInput, "first_registration"> & { id: string; first_registration: string | null; updated_at?: string };
export type Errors = Record<string, string>;
export const isPro = (kind: string) => kind !== "Particulier";
export const customerName = (c: { kind: string; company: string; first_name: string; last_name: string; name: string }) =>
  isPro(c.kind) && c.company ? c.company : c.first_name && c.last_name ? `${c.first_name} ${c.last_name}` : c.name;

/** Même tolérance que la base : un champ déjà vide sur une ancienne fiche ne bloque pas les autres corrections. */
const keepOld = (errors: Errors, before: Record<string, unknown> | null | undefined, input: Record<string, unknown>) =>
  before ? Object.fromEntries(Object.entries(errors).filter(([k]) => ["change_owner", "mileage"].includes(k) || (before[k] || "") !== (input[k] || ""))) : errors;

export function customerErrors(raw: CustomerForm, before?: Customer | null): Errors {
  const parsed = customerSchema.safeParse(raw);
  if (!parsed.success) return Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
  const c = parsed.data, e: Errors = {};
  if (!c.last_name) e["last_name"] = "Renseignez le nom du client";
  else if (!personNameOk(c.last_name)) e["last_name"] = "Ce nom n’est pas valable : écrivez le nom réel, en lettres";
  if (!c.first_name) e["first_name"] = "Renseignez le prénom du client";
  else if (!personNameOk(c.first_name)) e["first_name"] = "Ce prénom n’est pas valable : écrivez le prénom réel, en lettres";
  if (!c.phone) e["phone"] = "Renseignez un numéro de téléphone";
  else if (!phoneE164(c.phone)) e["phone"] = "Numéro non reconnu pour ce pays. Exemple : 06 12 34 56 78";
  if (!c.email) e["email"] = "Renseignez une adresse e-mail";
  else if (!emailOk(c.email)) e["email"] = "Adresse e-mail non valable. Exemple : prenom.nom@orange.fr";
  if (!c.country) e["country"] = "Choisissez le pays";
  if (isPro(c.kind)) {
    if (!c.company || isPlaceholder(c.company)) e["company"] = "Renseignez la raison sociale";
    if (["", "FR"].includes(c.country)) {
      if (!c.siret) e["siret"] = "Renseignez le SIRET (14 chiffres)";
      else if (!siretOk(c.siret)) e["siret"] = "SIRET non valable : vérifiez les 14 chiffres";
    }
    if (c.vat_number && !/^[A-Z]{2}[A-Z0-9]{2,13}$/.test(c.vat_number)) e["vat_number"] = "N° de TVA non valable. Exemple : FR 12 345678901";
  }
  if (c.address && isPlaceholder(c.address)) e["address"] = "Écrivez l’adresse réelle, ou laissez vide pour le moment";
  if (c.country === "FR" && c.postal_code && !/^\d{5}$/.test(c.postal_code)) e["postal_code"] = "Le code postal comporte 5 chiffres";
  return keepOld(e, before && before.kind === c.kind && before.country === c.country ? before : null, c);
}
export function vehicleErrors(raw: VehicleForm, before?: Vehicle | null): Errors {
  const parsed = vehicleSchema.safeParse(raw);
  if (!parsed.success) return Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
  const v = parsed.data, e: Errors = {};
  if (!v.customer_id) e["customer_id"] = "Choisissez un client";
  if (!plateKey(v.plate)) e["plate"] = "Renseignez l’immatriculation";
  else if (!v.plate_kind && !plateFormat(v.plate)) e["plate"] = "Immatriculation non reconnue. Exemples : AB-123-CD ou 123 ABC 59. Sinon, choisissez le cas particulier";
  if (v.plate_kind && v.plate_note.length < 5) e["plate_note"] = "Précisez le cas particulier (5 caractères au moins)";
  if (v.vin && !vinOk(v.vin) && v.vin_note.length < 5) e["vin"] = "Le VIN comporte 17 caractères, sans I, O ni Q";
  if (!v.brand || isPlaceholder(v.brand)) e["brand"] = "Renseignez la marque";
  if (!v.model || isPlaceholder(v.model)) e["model"] = "Renseignez le modèle";
  if (v.color && isPlaceholder(v.color)) e["color"] = "Indiquez la couleur réelle, ou laissez vide pour le moment";
  if (v.first_registration && (!/^\d{4}-\d{2}-\d{2}$/.test(v.first_registration) || v.first_registration < "1890-01-01" || v.first_registration > new Date().toISOString().slice(0, 10))) e["first_registration"] = "Date non valable ou future";
  if (before && before.customer_id !== v.customer_id && !v.change_owner) e["change_owner"] = "Confirmez le changement de propriétaire";
  if (before && v.mileage < before.mileage && (v.mileage_reason ?? "").trim().length < 5) e["mileage"] = `Inférieur au dernier relevé (${before.mileage.toLocaleString("fr-FR")} km) : indiquez le motif de la correction`;
  return keepOld(e, before && before.plate_kind === v.plate_kind ? before : null, v);
}
export const blankCustomer: CustomerInput = customerSchema.parse({ kind: "Particulier", country: "FR" });
export const blankVehicle: VehicleInput = vehicleSchema.parse({});
export type Registry = { customers: Customer[]; vehicles: Vehicle[] };
export function makeRegistry(cases: Case[]): Registry {
  return {
    customers: cases.map((c, i) => ({ ...blankCustomer, country: "", id: `customer-${i}`, name: c.client_name, phone: c.phone })),
    vehicles: cases.map((c, i) => ({ ...blankVehicle, id: `vehicle-${i}`, customer_id: `customer-${i}`, plate: c.plate, brand: c.brand, model: c.model, mileage: c.mileage, first_registration: null })),
  };
}
export function saveDemoCustomer(data: Registry, input: CustomerInput, id: string): Registry {
  const bad = Object.values(customerErrors(input, data.customers.find((c) => c.id === id)))[0];
  if (bad) throw Error(bad);
  const parsed = customerSchema.parse(input);
  const row = { ...parsed, name: customerName(parsed), id };
  return { ...data, customers: [row, ...data.customers.filter((c) => c.id !== id)] };
}
export function saveDemoVehicle(data: Registry, input: VehicleInput, id: string): Registry {
  const parsed = vehicleSchema.parse(input);
  const bad = Object.values(vehicleErrors(input, data.vehicles.find((v) => v.id === id)))[0];
  if (bad) throw Error(bad);
  if (!data.customers.some((c) => c.id === parsed.customer_id))
    throw Error("Choisissez un client existant");
  if (data.vehicles.some((v) => v.id !== id && plateKey(v.plate) === plateKey(parsed.plate)))
    throw Error("Cette immatriculation possède déjà une fiche");
  const row = {
    ...parsed,
    plate: (!parsed.plate_kind && plateFormat(parsed.plate)) || parsed.plate.toUpperCase(),
    id,
    first_registration: parsed.first_registration || null,
  };
  return { ...data, vehicles: [row, ...data.vehicles.filter((v) => v.id !== id)] };
}
export function canLinkCase(c: Case, v: Vehicle) {
  return plateKey(c.plate) === plateKey(v.plate) && (!c.vehicle_id || c.vehicle_id === v.id);
}
