import { z } from "zod";
import type { Case } from "./workshop";
export const customerKinds = ["Particulier", "Professionnel", "Flotte", "Assurance"] as const;
export const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const customerSchema = z.object({
  kind: z.enum(customerKinds),
  name: z.string().trim().min(1, "Renseignez le nom du client").max(200),
  email: z.union([z.literal(""), z.email("Adresse e-mail invalide")]),
  phone: z.string().max(30),
  address: z.string().max(500),
  postal_code: z.string().max(20),
  city: z.string().max(200),
  company: z.string().max(200),
  siret: z.string().max(30),
  notes: z.string().max(5000),
});
export const vehicleSchema = z.object({
  customer_id: z.string().min(1, "Choisissez un client"),
  plate: z
    .string()
    .trim()
    .min(1, "Renseignez l’immatriculation")
    .max(20)
    .refine((v) => plateKey(v).length > 0, "Immatriculation invalide"),
  vin: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => v === "" || /^[A-HJ-NPR-Z0-9]{17}$/.test(v),
      "Le VIN doit contenir 17 caractères, sans I, O ni Q",
    ),
  brand: z.string().trim().min(1, "Renseignez la marque").max(100),
  model: z.string().trim().min(1, "Renseignez le modèle").max(100),
  engine: z.string().max(200),
  mileage: z.coerce
    .number()
    .int()
    .min(0, "Le kilométrage ne peut pas être négatif")
    .max(2147483647),
  first_registration: z
    .string()
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Date invalide"),
  notes: z.string().max(5000),
});
export type CustomerInput = z.infer<typeof customerSchema>;
export type VehicleInput = z.infer<typeof vehicleSchema>;
export type Customer = CustomerInput & { id: string };
export type Vehicle = Omit<VehicleInput, "first_registration"> & {
  id: string;
  first_registration: string | null;
};
export type Registry = { customers: Customer[]; vehicles: Vehicle[] };
export function makeRegistry(cases: Case[]): Registry {
  return {
    customers: cases.map((c, i) => ({
      id: `customer-${i}`,
      kind: "Particulier",
      name: c.client_name,
      email: "",
      phone: c.phone,
      address: "",
      postal_code: "",
      city: "",
      company: "",
      siret: "",
      notes: "",
    })),
    vehicles: cases.map((c, i) => ({
      id: `vehicle-${i}`,
      customer_id: `customer-${i}`,
      plate: c.plate,
      vin: "",
      brand: c.brand,
      model: c.model,
      engine: "",
      mileage: c.mileage,
      first_registration: null,
      notes: "",
    })),
  };
}
export function saveDemoCustomer(data: Registry, input: CustomerInput, id: string): Registry {
  const row = { ...customerSchema.parse(input), id };
  return { ...data, customers: [row, ...data.customers.filter((c) => c.id !== id)] };
}
export function saveDemoVehicle(data: Registry, input: VehicleInput, id: string): Registry {
  const parsed = vehicleSchema.parse(input);
  if (!data.customers.some((c) => c.id === parsed.customer_id))
    throw Error("Choisissez un client existant");
  if (data.vehicles.some((v) => v.id !== id && plateKey(v.plate) === plateKey(parsed.plate)))
    throw Error("Cette immatriculation possède déjà une fiche");
  const row = {
    ...parsed,
    plate: parsed.plate.toUpperCase(),
    id,
    first_registration: parsed.first_registration || null,
  };
  return { ...data, vehicles: [row, ...data.vehicles.filter((v) => v.id !== id)] };
}
export function canLinkCase(c: Case, v: Vehicle) {
  return plateKey(c.plate) === plateKey(v.plate) && (!c.vehicle_id || c.vehicle_id === v.id);
}
