import { describe, it, expect } from "vitest";
import {
  blankCustomer,
  blankVehicle,
  vehicleErrors,
  customerSchema,
  vehicleSchema,
  makeRegistry,
  saveDemoCustomer,
  saveDemoVehicle,
  canLinkCase,
} from "@/lib/registry";
import { makeDemo, demoAction } from "@/lib/workshop";
const customer = {
  ...blankCustomer,
  kind: "Professionnel" as const,
  first_name: "Zoé",
  last_name: "D’Essai",
  email: "contact@garage-horizon.test",
  phone: "03 20 00 00 00",
  address: "10 rue des Lilas",
  postal_code: "59175",
  city: "Vendeville",
  company: "Horizon",
  siret: "73282932000074",
  notes: "",
};
const vehicle = {
  ...blankVehicle,
  customer_id: "customer-0",
  plate: "ZZ-123-ZZ",
  vin: "VF1RFB00123456789",
  brand: "Renault",
  model: "Clio",
  engine: "Essence",
  mileage: 12000,
  first_registration: "2020-01-01",
  notes: "",
};
describe("Répertoire clients et véhicules", () => {
  it("conserve les quatre types de clients et leurs coordonnées", () => {
    for (const kind of ["Particulier", "Professionnel", "Flotte", "Assurance"])
      expect(customerSchema.parse({ ...customer, kind }).kind).toBe(kind);
    const r = saveDemoCustomer(makeRegistry(makeDemo().cases), customer, "new");
    expect(r.customers.find((c) => c.id === "new")?.email).toBe("contact@garage-horizon.test");
  });
  it("refuse un VIN invalide", () => {
    for (const vin of ["VF1OFB00123456789", "123"]) expect(vehicleErrors({ ...vehicle, vin })["vin"]).toContain("17 caractères");
    expect(vehicleErrors(vehicle)).toEqual({});
  });
  it("refuse un kilométrage négatif", () => {
    expect(vehicleSchema.safeParse({ ...vehicle, mileage: -1 }).success).toBe(false);
  });
  it("refuse une fiche véhicule sans client existant", () => {
    expect(() =>
      saveDemoVehicle(
        makeRegistry(makeDemo().cases),
        { ...vehicle, customer_id: "missing" },
        "new",
      ),
    ).toThrow("client existant");
  });
  it("empêche les doublons de plaque malgré les séparateurs", () => {
    let r = makeRegistry(makeDemo().cases);
    r = saveDemoVehicle(r, vehicle, "new");
    expect(() => saveDemoVehicle(r, { ...vehicle, plate: "zz123zz" }, "other")).toThrow(
      "déjà une fiche",
    );
  });
  it("modifie une fiche sans supprimer son véhicule", () => {
    const r = makeRegistry(makeDemo().cases);
    const next = saveDemoCustomer(r, customer, "customer-0");
    expect(next.vehicles).toEqual(r.vehicles);
    expect(next.customers.filter((c) => c.id === "customer-0")).toHaveLength(1);
  });
  it("rattache uniquement un dossier de même plaque non lié ailleurs", () => {
    const d = makeDemo(),
      r = makeRegistry(d.cases),
      v = r.vehicles[0]!;
    expect(canLinkCase({ ...d.cases[0]!, plate: "ab123cd", vehicle_id: null }, v)).toBe(true);
    expect(canLinkCase({ ...d.cases[1]!, vehicle_id: null }, v)).toBe(false);
    expect(canLinkCase({ ...d.cases[0]!, vehicle_id: "other" }, v)).toBe(false);
  });
  it("crée une entrée distincte et conserve les coordonnées historiques", () => {
    const d = makeDemo();
    const next = demoAction(
      d,
      "create",
      null,
      {
        vehicle_id: "vehicle-0",
        plate: "AB-123-CD",
        brand: "Peugeot",
        model: "308",
        client_name: "Nouveau contact",
        phone: "0600000000",
      },
      "2026-12-10T12:00:00Z",
    );
    expect(next.cases).toHaveLength(d.cases.length + 1);
    expect(next.cases[0]?.vehicle_id).toBe("vehicle-0");
    expect(next.cases.find((c) => c.id === "demo-0")?.client_name).toBe("Thomas Martin");
  });
});
