/**
 * Annuaires publics gratuits, sans clé : Base Adresse Nationale (Géoplateforme) et Recherche d’entreprises (DINUM).
 * Seul le texte de l’adresse ou le SIRET est transmis, jamais le nom, le téléphone ou l’e-mail du client.
 * En cas d’indisponibilité, la saisie manuelle reste possible.
 */
export type FoundAddress = { label: string; address: string; postal_code: string; city: string };
const timeout = (signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(4000)]) : AbortSignal.timeout(4000));

export async function searchAddress(text: string, signal?: AbortSignal): Promise<FoundAddress[]> {
  const q = text.trim();
  if (q.length < 5) return [];
  const r = await fetch(`https://data.geopf.fr/geocodage/search?${new URLSearchParams({ q: q.slice(0, 200), limit: "5", autocomplete: "1" })}`, { signal: timeout(signal), referrerPolicy: "no-referrer", credentials: "omit" });
  if (!r.ok) throw Error("Service indisponible");
  const data = (await r.json()) as { features?: { properties?: Record<string, unknown> }[] };
  return (data.features ?? []).flatMap(({ properties: p }) =>
    p && ["housenumber", "street", "locality"].includes(String(p["type"])) ? [{ label: String(p["label"]), address: String(p["name"]), postal_code: String(p["postcode"] ?? ""), city: String(p["city"] ?? "") }] : [],
  );
}
export type FoundCompany = { company: string; address: string; postal_code: string; city: string; closed: boolean };
export function readCompany(data: unknown, siret: string): FoundCompany | null {
  const row = (data as { results?: Record<string, unknown>[] }).results?.[0];
  const list = [...((row?.["matching_etablissements"] as Record<string, unknown>[] | undefined) ?? []), row?.["siege"] as Record<string, unknown> | undefined];
  const place = list.find((e) => e?.["siret"] === siret);
  if (!row || !place) return null;
  const postal_code = String(place["code_postal"] ?? ""), city = String(place["libelle_commune"] ?? "");
  const full = String(place["adresse"] ?? "");
  return { company: String(row["nom_raison_sociale"] ?? row["nom_complet"] ?? ""), address: postal_code && full.includes(postal_code) ? full.slice(0, full.lastIndexOf(postal_code)).trim() : full, postal_code, city, closed: place["etat_administratif"] === "F" };
}
export async function findCompany(siret: string, signal?: AbortSignal): Promise<FoundCompany | null> {
  const id = siret.replace(/\s/g, "");
  const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: id, per_page: "1" })}`, { signal: timeout(signal), referrerPolicy: "no-referrer", credentials: "omit" });
  if (!r.ok) throw Error("Service indisponible");
  return readCompany(await r.json(), id);
}
