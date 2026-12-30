/** Parcours réel jusqu’à la réception, pour les tests d’intégration : devis accepté avec justificatif, puis état des lieux signé. Supabase JETABLE uniquement. */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL = process.env["SUPABASE_IT_URL"] ?? "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = SupabaseClient<any, any, any>;
export const service = (): Client => createClient(URL, process.env["SUPABASE_IT_SERVICE_KEY"] ?? "", opts);
const must = <T,>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
};
let desk: Promise<Client> | undefined;
/** Collaborateur administrateur fictif propre aux préparations, pour ne pas fausser les droits testés. */
export function office(): Promise<Client> {
  return (desk ??= (async () => {
    const email = `prep-${crypto.randomUUID()}@example.test`, password = "Mot-de-passe-fictif-2026!";
    const made = await service().auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: "Préparation fictive" } });
    if (made.error) throw made.error;
    must(await service().from("user_roles").insert({ user_id: made.data.user.id, role: "responsable" }).select());
    const c = createClient(URL, process.env["SUPABASE_IT_ANON_KEY"] ?? "", opts);
    const signed = await c.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    // La finalisation exige les informations légales de l’émetteur.
    if ((must(await service().rpc("company_missing_fields")) as string[]).length)
      must(await service().from("company_settings").update({ company_name: "Atelier Fictif", address: "1 rue Fictive", legal_form: "SAS", capital: "1 000 €", siret: "12345678901234", vat_number: "FR00000000000", insurance: "Assureur fictif" }).eq("id", 1).select("id"));
    return c;
  })());
}
export const fullInspection = { at: "2026-12-25T08:00:00Z", mileage: 1300, energy: "carburant", level: 50, reason: "Choc", keys: 2, damages: [] };
export const signer = (name: string) => ({ name, consent: true, image: `data:image/png;base64,${"A".repeat(400)}` });
const lines = [{ kind: "Main-d’œuvre", label: "Réparation fictive", qty: 1, unit_price: 100 }];

/** Justificatif fictif déposé dans le dossier. */
export async function proof(caseId: string) {
  const path = `${caseId}/accord-devis-${crypto.randomUUID()}.pdf`;
  must(await service().storage.from("dossiers").upload(path, new Uint8Array([37, 80, 68, 70]), { contentType: "application/pdf" }));
  return path;
}
export const accord = async (caseId: string, patch: object = {}) => ({ method: "Signature", name: "Client Fictif", proof_path: await proof(caseId), ...patch });
export const saveQuote = async (caseId: string, own: object[] = lines, extra: object = {}, by?: Client) =>
  must(await (by ?? (await office())).rpc("quote_action", { p_action: "save", p_id: null, p_data: { case_id: caseId, customer_name: "Client Fictif", customer_address: "1 rue de l’Essai, 59000 Lille", vat_rate: 20, lines: own, ...extra } })) as string;
/** Devis figé, avec un PDF fictif archivé, comme le fait le serveur. */
export async function finalize(id: string) {
  const review = must(await (await office()).rpc("quote_finalization", { p_quote: id })) as { key: string; quote: { number: string } };
  const path = `devis/${review.quote.number}/final-${crypto.randomUUID()}.pdf`;
  must(await service().storage.from("archives").upload(path, new Uint8Array([37, 80, 68, 70]), { contentType: "application/pdf" }));
  const actor = (await (await office()).auth.getUser()).data.user!.id;
  const done = await service().rpc("quote_finalized", { p_quote: id, p_actor: actor, p_key: review.key, p_path: path, p_sha256: "a".repeat(64), p_slot: { page: 1 } });
  if (done.error) throw new Error(done.error.message);
  return id;
}
export async function acceptedQuote(caseId: string, own?: object[], extra?: object) {
  const id = await finalize(await saveQuote(caseId, own, extra));
  must(await (await office()).rpc("quote_action", { p_action: "accept", p_id: id, p_data: await accord(caseId) }));
  return id;
}
/** Fiches complètes, telles que les exigent les contrôles de qualité. */
export const fullCustomer = { first_name: "Camille", last_name: "Fictif", name: "Client Fictif", email: "client@example.test", phone: "+33612345678", address: "1 rue de l’Essai", postal_code: "59000", city: "Lille", country: "FR" };
export const fullVehicle = { brand: "Marque", model: "Berline", vin_note: "VIN fictif non relevé (essai)", first_registration: "2020-01-15", energy: "Essence", color: "Gris", paint_code: "GF01", plate_kind: "provisoire", plate_note: "Plaque fictive (essai)" };
/** Client propre à une plaque : le nom ne contient que des lettres, le téléphone et l’e-mail sont uniques. */
export const lastName = (plate: string) => `Essai${plate.replace(/\W/g, "").toLowerCase().replace(/\d/g, (d) => "abcdefghij"[Number(d)]!)}`;
export const person = (plate: string) => ({ ...fullCustomer, name: undefined, kind: "Particulier", last_name: lastName(plate), phone: `06${String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1e8).padStart(8, "0")}`, email: `${lastName(plate)}@example.test` });
export const fullCase = { reason: "Choc fictif", care_mode: "particulier", damage: "Aile avant enfoncée (essai)" };
/** Complète un dossier créé à l’accueil : prise en charge, dommages et photo. */
export async function complete(caseId: string) {
  must(await service().from("cases").update(fullCase).eq("id", caseId).select("id"));
  await photo(caseId);
  return caseId;
}
/** Tous les points communs du contrôle qualité, conformes. */
export const goodChecks = async () => (must(await service().from("inspection_checklist").select("label").eq("active", true).eq("phase", "controle").eq("scope", "toutes")) as { label: string }[]).map((k) => ({ label: k.label, result: "conforme" }));
export async function photo(caseId: string) {
  must(await service().storage.from("dossiers").upload(`${caseId}/dommage-${crypto.randomUUID()}.jpg`, new Uint8Array([255, 216, 255, 217]), { contentType: "image/jpeg" }));
}
/** Dossier relié à une fiche véhicule, sans devis. */
export async function openCase(plate: string, patch: object = {}) {
  const customer = must(await service().from("customers").insert(fullCustomer).select("id").single()).id as string;
  const vehicle = must(await service().from("vehicles").insert({ ...fullVehicle, customer_id: customer, plate }).select("id").single()).id as string;
  const id = must(await service().from("cases").insert({ vehicle_id: vehicle, plate, brand: "Marque", model: "Test", client_name: "Client Fictif", ...fullCase, ...patch }).select("id").single()).id as string;
  await photo(id);
  return id;
}
export const revision = async (id: string) => must(await service().from("inspections").select("revision").eq("id", id).single()).revision as number;
export async function draftReception(caseId: string, by?: Client) {
  const c = by ?? (await office());
  const id = must(await c.rpc("start_inspection", { p_case: caseId, p_kind: "reception" })) as string;
  must(await c.rpc("save_inspection", { p_id: id, p_revision: await revision(id), p_data: fullInspection }));
  return id;
}
export const signReception = async (id: string, by?: Client) =>
  (by ?? (await office())).rpc("sign_inspection", { p_id: id, p_revision: await revision(id), p_photos: [], p_client: signer("Client Fictif"), p_staff: signer("Accueil Fictif") });
export async function receive(caseId: string) {
  must(await signReception(await draftReception(caseId)));
}
/** Véhicule réceptionné sur un devis accepté : état de départ de la plupart des essais d’atelier. */
export async function receivedCase(plate: string, patch: object = {}) {
  const id = await openCase(plate, patch);
  await acceptedQuote(id);
  await receive(id);
  return id;
}
