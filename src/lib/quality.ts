/**
 * Qualité des données. La base fait autorité (migrations 0037 et 0038 : `data_rules`, `gate_issues`) ;
 * ce fichier reprend les mêmes règles de saisie pour les afficher sous chaque champ. Parité vérifiée par les tests.
 */
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/min";

const compact = (s: string) => s.replace(/\s/g, "");
/** Mots saisis pour franchir un champ obligatoire. */
export const isPlaceholder = (s: string) =>
  /^(n[./]?a\.?|n[ée]ant|inconnue?|aucune?|sans|test|essai|client|x{2,}|\?+|[-._0]+|a compl[ée]ter|à compl[ée]ter|non renseign[ée]e?)$/.test(s.trim().toLowerCase());
export const personNameOk = (s: string) => /^\p{L}[\p{L} .'’-]*$/u.test(s.trim()) && !isPlaceholder(s);
export const emailOk = (s: string) =>
  /^[a-z0-9._%+'-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(s) && !s.includes("..") && s.length <= 254 &&
  !/^(aucun|inconnu|pasdemail|pas-de-mail|sansmail|noemail|noreply|no-reply|test)@/i.test(s) && !/@(example|exemple|test|aucun|inconnu)\.(com|fr|org|net)$/i.test(s);

const typos: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gmail.fr": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gnail.com": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com", "hotmail.con": "hotmail.com", "hotmial.fr": "hotmail.fr", "outlok.com": "outlook.com", "outlook.con": "outlook.com", "outlok.fr": "outlook.fr",
  "orage.fr": "orange.fr", "orange.com": "orange.fr", "wanado.fr": "wanadoo.fr", "wanadoo.com": "wanadoo.fr", "yaho.fr": "yahoo.fr", "yahou.fr": "yahoo.fr", "yaho.com": "yahoo.com", "laposte.fr": "laposte.net", "fre.fr": "free.fr", "free.com": "free.fr", "sfr.com": "sfr.fr",
};
/** Adresse probablement voulue quand le domaine ressemble à une faute de frappe ; jamais corrigée d’office. */
export function emailSuggestion(email: string): string | null {
  const [name, domain] = email.trim().toLowerCase().split("@");
  return name && domain && typos[domain] ? `${name}@${typos[domain]}` : null;
}

const names = new Intl.DisplayNames(["fr"], { type: "region" });
const near = ["FR", "BE", "LU", "NL", "DE", "GB", "CH", "IT", "ES", "PT"];
export const countries = getCountries()
  .map((code) => ({ code: code as string, name: names.of(code) ?? code, dial: `+${getCountryCallingCode(code)}` }))
  .sort((a, b) => (near.includes(a.code) || near.includes(b.code) ? (near.indexOf(a.code) + 99) % 99 - (near.indexOf(b.code) + 99) % 99 : a.name.localeCompare(b.name, "fr")));
export const countryName = (code: string) => (code ? (names.of(code) ?? code) : "");

/** Format international, ou null si le numéro n’existe pas dans le pays choisi. */
export function phoneE164(text: string, country = "FR"): string | null {
  const p = parsePhoneNumberFromString(text.replace(/\(0\)/g, ""), country as CountryCode);
  return p?.isValid() ? p.number : null;
}
export function phoneParts(text: string): { country: string; text: string } {
  const p = parsePhoneNumberFromString(text, "FR");
  return p?.isValid() ? { country: p.country ?? "FR", text: p.formatNational() } : { country: "FR", text };
}
export const phoneLabel = (text: string) => {
  const p = parsePhoneNumberFromString(text, "FR");
  return p?.isValid() ? (p.country === "FR" ? p.formatNational() : p.formatInternational()) : text;
};

/** Plaque française remise en forme : SIV (AB-123-CD) ou ancien format (123 ABC 59). Null si elle n’est pas reconnue. */
export function plateFormat(text: string): string | null {
  const k = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-HJ-NP-TV-Z]{2}\d{3}[A-HJ-NP-TV-Z]{2}$/.test(k)) return `${k.slice(0, 2)}-${k.slice(2, 5)}-${k.slice(5)}`;
  const old = /^(\d{1,4})([A-Z]{1,3}?)(0[1-9]|[1-8]\d|9[0-5]|2[AB]|97[1-6])$/.exec(k);
  return old ? `${old[1]} ${old[2]} ${old[3]}` : null;
}
export const plateKinds = {
  "": "Immatriculation française",
  etrangere: "Immatriculation étrangère",
  ancienne: "Ancienne immatriculation particulière",
  collection: "Véhicule de collection",
  provisoire: "Immatriculation provisoire (WW, W garage)",
  non_immatricule: "Véhicule non immatriculé",
} as const;
export const energies = ["Essence", "Diesel", "Hybride", "Hybride rechargeable", "Électrique", "GPL", "GNV", "Éthanol", "Hydrogène", "Autre"] as const;
export const cleanVin = (s: string) => s.toUpperCase().replace(/[\s-]/g, "");
export const vinOk = (s: string) => /^[A-HJ-NPR-Z0-9]{17}$/.test(s);

export function siretOk(text: string): boolean {
  const s = compact(text);
  if (!/^\d{14}$/.test(s) || /^0+$/.test(s)) return false;
  const digits = [...s].map(Number);
  const luhn = digits.reduce((t, d, i) => t + (i % 2 === 0 ? Math.floor((d * 2) / 10) + ((d * 2) % 10) : d), 0);
  // La Poste : règle propre à ses établissements.
  return luhn % 10 === 0 || (s.startsWith("356000000") && digits.reduce((a, b) => a + b, 0) % 5 === 0);
}

// ---------------------------------------------------------------- Suivi d’un dossier
export type CheckState = "ok" | "manquant" | "invalide" | "tiers" | "sans_objet";
export type Entity = "client" | "vehicule" | "dossier" | "devis";
export type Check = {
  code: string; entity: Entity; field: string; label: string; message: string; gate: number; condition: string;
  state: CheckState; derogable: boolean; exception: string | null; exception_id: string | null;
};
export type CaseQuality = { grace: boolean; score: number | null; scores: Partial<Record<Entity, number>>; dimensions: Record<string, number>; checks: Check[] };
export const gateLabels = ["Conseillé", "Création du client", "Création du véhicule", "Finalisation du devis", "Envoi du devis", "Acceptation", "Réception du véhicule", "Démarrage des travaux", "Contrôle qualité", "Facturation et restitution"] as const;
export const entityLabels: Record<Entity, string> = { client: "Client", vehicule: "Véhicule", dossier: "Dossier", devis: "Devis" };
export const dimensionLabels: Record<string, string> = { completude: "Complétude", validite: "Validité", unicite: "Unicité", coherence: "Cohérence", verification: "Vérification" };
export type Status = "complet" | "a_completer" | "bloquant" | "sans_objet" | "tiers" | "exception";
export const statusText: Record<Status, string> = {
  complet: "Complet", a_completer: "À compléter", bloquant: "Anomalie bloquante", sans_objet: "Non applicable", tiers: "En attente d’un tiers", exception: "Exception accordée",
};
/** Une règle déjà exigée à l’étape atteinte bloque ; les suivantes restent à compléter. */
export function checkStatus(k: Pick<Check, "state" | "gate" | "exception">, next: number): Status {
  if (k.state === "ok") return "complet";
  if (k.state === "sans_objet") return "sans_objet";
  if (k.exception) return "exception";
  if (k.state === "tiers") return "tiers";
  return k.gate > 0 && k.gate <= next ? "bloquant" : "a_completer";
}
/** Prochaine étape contrôlée du dossier. */
export function nextGate(c: { quote_state?: string | null | undefined; reception_origin?: string | null | undefined; quality_checked_at?: string | null | undefined }, working: boolean): number {
  if (c.quality_checked_at) return 9;
  if (c.reception_origin) return working ? 8 : 7;
  return c.quote_state === "accepte" ? 6 : 3;
}
/** Où corriger une règle : la fiche concernée s’ouvre sur le bon champ. */
export function fixTarget(k: { entity: string; field: string }, c: { customer_id?: string | null | undefined; vehicle_id?: string | null | undefined }) {
  if (k.entity === "client" && c.customer_id) return { to: "/clients" as const, search: { id: c.customer_id, champ: k.field } };
  if (k.entity === "vehicule" && c.vehicle_id) return { to: "/vehicules" as const, search: { id: c.vehicle_id, champ: k.field } };
  return null;
}
export const careModes = { particulier: "Le client (particulier)", entreprise: "L’entreprise du client", assurance: "L’assurance", mixte: "Client et assurance", autre: "Autre (à préciser)" } as const;
export type Claim = Partial<Record<"insurer" | "number" | "date" | "policy" | "expert" | "expert_contact" | "report" | "approval" | "approval_ref", string>> & { deductible?: number | string; covered?: number | string };

// ---------------------------------------------------------------- Tableau de bord
export type BoardRow = { entity: Entity; id: string; label: string; number: number | null; grace: boolean; score: number; issues: { code: string; label: string; message: string; state: CheckState; gate: number }[] };
export type Board = {
  score: number | null; exceptions: number; dimensions: Record<string, number> | null;
  entities: Partial<Record<Entity, { score: number; total: number; complete: number }>> | null;
  rules: { code: string; label: string; entity: Entity; gate: number; count: number }[];
  rows: BoardRow[]; history: { day: string; score: number }[];
};
export const filterBoard = (rows: BoardRow[], f: { objet?: string | undefined; regle?: string | undefined; q?: string | undefined }) =>
  rows.filter((r) => (!f.objet || r.entity === f.objet) && (!f.regle || r.issues.some((i) => i.code === f.regle)) && (!f.q || r.label.toLocaleLowerCase("fr").includes(f.q.toLocaleLowerCase("fr"))));
