import { z } from "zod";
import { bodyTypes, views, type BodyType, type View } from "./vehicle-silhouettes";

/** États des lieux : types, libellés et contrôles partagés par l’écran, le PDF et les tests. Les règles qui font foi sont dans la base (0025). */
export type InspectionKind = "reception" | "restitution";
export const kindLabels: Record<InspectionKind, string> = {
  reception: "réception",
  restitution: "restitution",
};

export const damageTypes = {
  rayure: "Rayure",
  enfoncement: "Enfoncement",
  choc: "Choc",
  impact: "Impact",
  fissure: "Fissure",
  casse: "Élément cassé",
  peinture: "Défaut de peinture",
  autre: "Autre",
} as const;
export type DamageType = keyof typeof damageTypes;

export const outcomeLabels = {
  repare: "Réparé",
  non_concerne: "Non concerné par l’intervention",
  non_repare: "Non réparé",
  a_controler: "À contrôler",
} as const;
export type Outcome = keyof typeof outcomeLabels;

export const resultLabels = {
  conforme: "Conforme",
  non_conforme: "Non conforme",
  non_applicable: "Non applicable",
} as const;
export type CheckResult = keyof typeof resultLabels;

export const scopeLabels = {
  toutes: "Toutes prestations",
  carrosserie: "Carrosserie",
  mecanique: "Mécanique",
  vitrage: "Remplacement de vitrage",
} as const;
export type Scope = keyof typeof scopeLabels;
export type Prestation = Exclude<Scope, "toutes">;
export const prestations: Prestation[] = ["carrosserie", "mecanique", "vitrage"];

export const photoSlots = {
  avant: "Avant du véhicule",
  arriere: "Arrière du véhicule",
  gauche: "Côté gauche",
  droit: "Côté droit",
  interieur: "Intérieur",
  compteur: "Compteur kilométrique",
  dommage: "Dommages constatés",
  supplementaire: "Photographies supplémentaires",
} as const;
export type PhotoSlot = keyof typeof photoSlots;
export const guidedSlots = [
  "avant",
  "arriere",
  "gauche",
  "droit",
  "interieur",
  "compteur",
] as const;

export const accessories = [
  "Carte grise",
  "Roue de secours",
  "Cric et outillage",
  "Gilet et triangle",
  "Écrou antivol",
  "Câble de recharge",
  "Siège enfant",
  "Support ou GPS",
  "Badge télépéage",
];

export const consentTexts: Record<InspectionKind, string> = {
  reception:
    "Je reconnais avoir pris connaissance de l’état apparent du véhicule et des observations consignées lors de sa réception.",
  restitution:
    "Je reconnais avoir récupéré mon véhicule et pris connaissance des travaux réalisés ainsi que des éventuelles observations et réserves indiquées sur cette fiche.",
};
export const staffConsent = "Je certifie l’exactitude des informations consignées sur cette fiche.";
export const rightsNotice =
  "Cette signature ne constitue pas une renonciation aux garanties légales ou contractuelles, ni aux droits du client.";

const text = (max: number) => z.string().max(max).catch("");
const damageSchema = z.object({
  id: z.string().min(1).max(60),
  view: z.enum(views),
  /** Position relative dans la vue, de 0 à 1. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  type: z.enum(Object.keys(damageTypes) as [DamageType, ...DamageType[]]),
  note: text(500),
});
export type Damage = z.infer<typeof damageSchema>;

const checkSchema = z.object({
  id: z.string(),
  label: z.string(),
  scope: z.enum(["toutes", "carrosserie", "mecanique", "vitrage"]),
  result: z.enum(["", "conforme", "non_conforme", "non_applicable"]).catch(""),
  note: text(500),
});
export type Check = z.infer<typeof checkSchema>;

export const dataSchema = z.object({
  at: z.string().catch(""),
  mileage: z.number().int().min(0).max(9_999_999).nullable().catch(null),
  energy: z.enum(["carburant", "batterie"]).catch("carburant"),
  level: z.number().min(0).max(100).nullable().catch(null),
  reason: text(2000),
  keys: z.number().int().min(0).max(20).nullable().catch(null),
  accessories: z.array(z.string().max(120)).max(40).catch([]),
  belongings: text(2000),
  notes: text(4000),
  body: z.enum(bodyTypes).catch("berline"),
  damages: z.array(damageSchema).max(60).catch([]),
  /** Restitution : devenir de chaque dommage relevé à la réception, par identifiant. */
  outcomes: z
    .record(
      z.string(),
      z.object({
        status: z.enum(["", "repare", "non_concerne", "non_repare", "a_controler"]),
        note: text(500),
      }),
    )
    .catch({}),
  scopes: z.array(z.enum(["carrosserie", "mecanique", "vitrage"])).catch([]),
  checks: z.array(checkSchema).max(80).catch([]),
  decision: z.enum(["", "sans_reserve", "avec_reserve"]).catch(""),
  reserve: text(3000),
});
export type InspectionData = z.infer<typeof dataSchema>;
export const parseData = (raw: unknown): InspectionData =>
  dataSchema.parse(raw && typeof raw === "object" ? raw : {});

const contextSchema = z.object({
  case_number: z.number(),
  quote_reference: z.string(),
  client_name: z.string(),
  phone: z.string(),
  email: z.string(),
  address: z
    .string()
    .nullable()
    .transform((v) => v ?? ""),
  plate: z.string(),
  brand: z.string(),
  model: z.string(),
  vin: z.string(),
  tasks: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      category: z.string(),
      status: z.string(),
    }),
  ),
  /** Contrôle qualité validé avant la sortie ; absent des fiches antérieures. */
  quality: z.object({ at: z.string(), by: z.string(), checks: z.array(z.object({ label: z.string(), result: z.string() })) }).nullish(),
  company: z
    .object({ company_name: z.string(), address: z.string(), siret: z.string() })
    .nullable(),
});
export type InspectionContext = z.infer<typeof contextSchema>;
export const parseContext = (raw: unknown): InspectionContext => contextSchema.parse(raw);

export type Inspection = {
  id: string;
  case_id: string;
  kind: InspectionKind;
  version: number;
  status: "brouillon" | "signe" | "remplace";
  revision: number;
  previous_id: string | null;
  reception_id: string | null;
  correction_reason: string;
  data: InspectionData;
  snapshot: InspectionContext | null;
  signed_at: string | null;
  content_sha256: string | null;
  pdf_path: string | null;
  pdf_sha256: string | null;
  updated_at: string;
};
export type Photo = {
  id: string;
  inspection_id: string;
  slot: PhotoSlot;
  damage_id: string | null;
  path: string;
  taken_at: string;
};
export type Signature = {
  party: "client" | "receptionnaire";
  name: string;
  quality: string;
  consent_text: string;
  image: string;
  signed_at: string;
};
/** « controle » : vérifié par l’atelier au contrôle qualité. « sortie » : vérifié avec le client à la restitution. */
export type Phase = "controle" | "sortie";
export const phaseLabels: Record<Phase, string> = { controle: "Contrôle qualité", sortie: "Restitution" };
export type ChecklistItem = { id: string; label: string; scope: Scope; position: number; phase: Phase };

export const BUCKET = "etats-des-lieux";
/** Copie allégée d’une photo, utilisée dans les PDF pour rester envoyable par e-mail. */
export const compactPath = (path: string) => path.replace(/\.jpg$/, "-p.jpg");

export const caseLabel = (number: number) => `D-${String(number).padStart(5, "0")}`;
export const reference = (kind: InspectionKind, caseNumber: number, version: number) =>
  `${kind === "reception" ? "EDL-R" : "EDL-S"}-${String(caseNumber).padStart(5, "0")}-V${version}`;

const PARIS = "Europe/Paris";
export const dateTime = (iso: string) =>
  iso && !Number.isNaN(Date.parse(iso))
    ? new Date(iso).toLocaleString("fr-FR", {
        timeZone: PARIS,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export const kilometres = (v: number | null) =>
  v === null ? "—" : `${v.toLocaleString("fr-FR")} km`;
/** Carburant en huitièmes de réservoir, batterie en pourcentage. */
export const levelLabel = (d: Pick<InspectionData, "energy" | "level">) =>
  d.level === null
    ? "—"
    : d.energy === "batterie"
      ? `Batterie ${Math.round(d.level)} %`
      : `Carburant ${fuelLabel(d.level)}`;
export function fuelLabel(level: number) {
  const eighths = Math.round(level / 12.5);
  return ["réserve", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8", "plein"][eighths] ?? "—";
}

/** Valeur d’un champ datetime-local, dans le fuseau de l’appareil. */
export function toLocalInput(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export function fromLocalInput(value: string) {
  const d = new Date(value);
  return value && !Number.isNaN(d.getTime()) ? d.toISOString() : "";
}

export function scopesFor(tasks: { category: string }[]): Prestation[] {
  const of = (c: string): Prestation | null =>
    /pare-brise|vitrage/i.test(c)
      ? "vitrage"
      : /mécani|service rapide|diagnostic/i.test(c)
        ? "mecanique"
        : /nettoyage|contrôle/i.test(c)
          ? null
          : "carrosserie";
  const found = new Set(tasks.map((t) => of(t.category)));
  return prestations.filter((p) => found.has(p));
}

/** Points applicables aux prestations choisies ; les réponses déjà saisies sont conservées. */
export function buildChecks(
  items: ChecklistItem[],
  scopes: Prestation[],
  previous: Check[],
  /** Contrôle qualité déjà validé : seuls les points de la restitution sont demandés. */
  exitOnly = false,
): Check[] {
  return [...items]
    .filter((i) => !exitOnly || i.phase === "sortie")
    .sort((a, b) => a.position - b.position)
    .filter((i) => i.scope === "toutes" || scopes.includes(i.scope))
    .map(({ id, label, scope }) => {
      const old = previous.find((c) => c.id === id);
      return { id, label, scope, result: old?.result ?? "", note: old?.note ?? "" };
    });
}

/** Repères numérotés : 1, 2, 3 à la réception ; les nouveaux dommages de la restitution continuent la suite. */
export function numbered(damages: Damage[], offset = 0) {
  return damages.map((damage, i) => ({ damage, number: offset + i + 1 }));
}

export type Problem = { step: string; message: string };
/** Ce qui empêche la signature. La base refait ces contrôles. */
export function problems(
  kind: InspectionKind,
  d: InspectionData,
  reception?: InspectionData | null,
): Problem[] {
  const out: Problem[] = [];
  const add = (step: string, message: string) => out.push({ step, message });
  if (!d.at) add("infos", "Renseignez la date et l’heure");
  if (d.mileage === null) add("infos", "Renseignez le kilométrage");
  if (d.level === null) add("infos", `Renseignez le niveau de ${d.energy}`);
  if (kind === "reception") {
    if (!d.reason.trim()) add("infos", "Renseignez le motif de l’intervention");
    if (d.keys === null) add("infos", "Renseignez le nombre de clés remises");
    return out;
  }
  if (d.mileage !== null && reception?.mileage != null && d.mileage < reception.mileage)
    add("infos", "Le kilométrage de sortie est inférieur à celui de l’entrée");
  const missing = (reception?.damages ?? []).filter((x) => !d.outcomes[x.id]?.status).length;
  if (missing)
    add(
      "comparaison",
      `Indiquez l’état de ${missing} dommage${missing > 1 ? "s" : ""} constaté${missing > 1 ? "s" : ""} à la réception`,
    );
  const open = d.checks.filter((c) => !c.result).length;
  if (open || !d.checks.length)
    add(
      "controle",
      `Complétez les vérifications de sortie (${open} point${open > 1 ? "s" : ""} restant${open > 1 ? "s" : ""})`,
    );
  if (d.checks.some((c) => c.result === "non_conforme" && !c.note.trim()))
    add("controle", "Précisez chaque point non conforme");
  if (!d.decision) add("signature", "Choisissez une restitution avec ou sans réserve");
  if (d.decision === "avec_reserve" && d.reserve.trim().length < 5)
    add("signature", "Décrivez la réserve du client");
  return out;
}

/** Oublis signalés avant la signature, sans la bloquer. */
export function warnings(kind: InspectionKind, d: InspectionData, photos: Photo[]): Problem[] {
  const out: Problem[] = [];
  const missing = guidedSlots.filter(
    (s) => !photos.some((p) => p.slot === s) && (kind === "reception" || s !== "interieur"),
  );
  if (missing.length)
    out.push({
      step: "photos",
      message: `Photos manquantes : ${missing.map((s) => photoSlots[s].toLowerCase()).join(", ")}`,
    });
  const without = d.damages.filter((x) => !photos.some((p) => p.damage_id === x.id)).length;
  if (without)
    out.push({
      step: "dommages",
      message: `${without} dommage${without > 1 ? "s" : ""} sans photo`,
    });
  return out;
}

export type { BodyType, View };
