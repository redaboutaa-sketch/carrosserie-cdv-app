import { describe, expect, it } from "vitest";
import { checkStatus, countries, emailOk, emailSuggestion, filterBoard, fixTarget, nextGate, personNameOk, phoneE164, phoneLabel, phoneParts, plateFormat, siretOk, type BoardRow } from "@/lib/quality";
import { blankCustomer, blankVehicle, customerErrors, vehicleErrors, type Customer, type Vehicle } from "@/lib/registry";
import { similarCustomers } from "@/lib/reception";
import { readCompany } from "@/lib/public-directories";
import { emails, names, phones, plates, sirets } from "./quality-cases";

const customer = { ...blankCustomer, first_name: "Zoé", last_name: "D’Essai", phone: "+33612345678", email: "zoe@orange.fr" };
const vehicle = { ...blankVehicle, customer_id: "c", plate: "AB-123-CD", brand: "Marque", model: "Berline" };
const keys = (e: object) => Object.keys(e).sort();

describe("qualité des données", () => {
  it("formats : téléphone, plaque, SIRET, nom, e-mail", () => {
    for (const [v, ok] of phones) expect(phoneE164(v), v).toBe(ok);
    for (const [v, ok] of plates) expect(plateFormat(v), v).toBe(ok);
    for (const [v, ok] of sirets) expect(siretOk(v), v).toBe(ok);
    for (const [v, ok] of names) expect(personNameOk(v), v).toBe(ok);
    for (const [v, ok] of emails) expect(emailOk(v), v).toBe(ok);
  });
  it("téléphone : pays choisi, France par défaut", () => {
    expect(countries[0]).toMatchObject({ code: "FR", dial: "+33" });
    expect(phoneE164("0470 12 34 56", "BE")).toBe("+32470123456");
    expect(phoneParts("+32470123456").country).toBe("BE");
    expect(phoneLabel("+33612345678")).toBe("06 12 34 56 78");
    expect(phoneLabel("numéro ancien")).toBe("numéro ancien");
  });
  it("e-mail : la faute probable est proposée, jamais corrigée d’office", () => {
    expect(emailSuggestion("Zoe@gmial.com")).toBe("zoe@gmail.com");
    expect(emailSuggestion("zoe@orange.fr")).toBeNull();
  });
  it("client particulier : cinq champs obligatoires, adresse demandée plus tard", () => {
    expect(customerErrors(customer)).toEqual({});
    expect(keys(customerErrors({ ...blankCustomer, country: "" }))).toEqual(["country", "email", "first_name", "last_name", "phone"]);
    expect(keys(customerErrors({ ...customer, last_name: "N/A", postal_code: "59" }))).toEqual(["last_name", "postal_code"]);
  });
  it("client professionnel : raison sociale et SIRET, sauf à l’étranger", () => {
    const pro = { ...customer, kind: "Professionnel" as const };
    expect(keys(customerErrors(pro))).toEqual(["company", "siret"]);
    expect(customerErrors({ ...pro, company: "Essai NV", country: "BE", vat_number: "BE 0123456789" })).toEqual({});
  });
  it("ancienne fiche : un manque ancien ne bloque pas une autre correction, une valeur effacée si", () => {
    const old: Customer = { ...blankCustomer, id: "x", name: "Ancien Client", country: "", phone: "+33612345678" };
    expect(customerErrors({ ...old, city: "Lille" }, old)).toEqual({});
    expect(keys(customerErrors({ ...old, phone: "" }, old))).toEqual(["phone"]);
    expect(keys(customerErrors({ ...old, kind: "Professionnel" }, old))).toContain("company");
  });
  it("véhicule : cas particuliers justifiés, propriétaire et kilométrage explicites", () => {
    expect(vehicleErrors(vehicle)).toEqual({});
    expect(keys(vehicleErrors({ ...vehicle, plate: "B-MW 1234" }))).toEqual(["plate"]);
    expect(keys(vehicleErrors({ ...vehicle, plate: "B-MW 1234", plate_kind: "etrangere" }))).toEqual(["plate_note"]);
    expect(vehicleErrors({ ...vehicle, plate: "B-MW 1234", plate_kind: "etrangere", plate_note: "Véhicule allemand" })).toEqual({});
    expect(keys(vehicleErrors({ ...vehicle, vin: "123" }))).toEqual(["vin"]);
    expect(vehicleErrors({ ...vehicle, vin: "12345678", vin_note: "Véhicule de 1965" })).toEqual({});
    const before: Vehicle = { ...vehicle, id: "v", mileage: 50000, first_registration: null };
    expect(keys(vehicleErrors({ ...before, customer_id: "autre", mileage: 40000 }, before))).toEqual(["change_owner", "mileage"]);
    expect(vehicleErrors({ ...before, customer_id: "autre", mileage: 40000, change_owner: true, mileage_reason: "Compteur changé" }, before)).toEqual({});
  });
  it("doublons : même SIRET signalé", () => {
    const c: Customer = { ...customer, id: "a", name: "Essai", siret: "73282932000074" };
    expect(similarCustomers({ name: "", phone: "", email: "", siret: "732 829 320 00074" }, [c])).toHaveLength(1);
  });
  it("états : bloquant à l’étape atteinte seulement ; exception et tiers à part", () => {
    const k = { state: "manquant" as const, gate: 6, exception: null };
    expect(checkStatus(k, 3)).toBe("a_completer"); expect(checkStatus(k, 6)).toBe("bloquant");
    expect(checkStatus({ ...k, exception: "motif" }, 6)).toBe("exception"); expect(checkStatus({ ...k, state: "tiers" }, 7)).toBe("tiers");
    expect(checkStatus({ ...k, gate: 0 }, 9)).toBe("a_completer"); expect(checkStatus({ ...k, state: "sans_objet" }, 9)).toBe("sans_objet");
    expect(nextGate({}, false)).toBe(3); expect(nextGate({ quote_state: "accepte" }, false)).toBe(6);
    expect(nextGate({ reception_origin: "devis" }, false)).toBe(7); expect(nextGate({ reception_origin: "devis" }, true)).toBe(8); expect(nextGate({ quality_checked_at: "x" }, true)).toBe(9);
  });
  it("liens directs et filtres du tableau", () => {
    expect(fixTarget({ entity: "client", field: "phone" }, { customer_id: "c" })).toEqual({ to: "/clients", search: { id: "c", champ: "phone" } });
    expect(fixTarget({ entity: "vehicule", field: "vin" }, {})).toBeNull();
    const rows = [{ entity: "client", id: "1", label: "Zoé", issues: [{ code: "client.nom" }] }, { entity: "vehicule", id: "2", label: "AB-123-CD", issues: [{ code: "vehicule.vin" }] }] as unknown as BoardRow[];
    expect(filterBoard(rows, { objet: "client" })).toHaveLength(1); expect(filterBoard(rows, { regle: "vehicule.vin", q: "ab-" })).toHaveLength(1); expect(filterBoard(rows, { q: "rien" })).toEqual([]);
  });
  it("annuaire des entreprises : l’établissement du SIRET demandé, jamais un autre", () => {
    const data = { results: [{ nom_raison_sociale: "ESSAI SARL", siege: { siret: "2", adresse: "9 RUE X 75001 PARIS" }, matching_etablissements: [{ siret: "1", adresse: "1 RUE DE L ESSAI 59000 LILLE", code_postal: "59000", libelle_commune: "LILLE", etat_administratif: "A" }] }] };
    expect(readCompany(data, "1")).toEqual({ company: "ESSAI SARL", address: "1 RUE DE L ESSAI", postal_code: "59000", city: "LILLE", closed: false });
    expect(readCompany(data, "3")).toBeNull(); expect(readCompany({}, "1")).toBeNull();
  });
});
