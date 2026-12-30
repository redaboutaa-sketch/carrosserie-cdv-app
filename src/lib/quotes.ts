import { z } from "zod";
import type { Case } from "./workshop";
import type { Registry } from "./registry";

export const quoteStatuses = ["Brouillon", "Finalisé", "Envoyé", "Accepté", "Refusé", "Annulé", "Remplacé", "Facturé"] as const;
export type QuoteStatus = (typeof quoteStatuses)[number];
export const acceptMethods = ["Signature", "E-mail", "Courrier"] as const;
/** `vat_rate` : taux de TVA propre à la ligne ; absent sur les anciens documents, qui gardent le taux du document. */
export type QuoteLine = {
  kind: string;
  label: string;
  qty: number;
  unit_price: number;
  vat_rate?: number;
  /** Prix d’achat unitaire HT : information interne, jamais imprimée sur un document client. */
  cost?: number;
};
/** Assurance d’un devis ou d’une facture : la prise en charge réduit le reste à payer par le client, jamais le total. */
export type QuoteInsurance = { name: string; claim_number: string; deductible: number; covered: number };
export const emptyInsurance: QuoteInsurance = { name: "", claim_number: "", deductible: 0, covered: 0 };
export function readInsurance(raw: unknown): QuoteInsurance {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return { name: text(r["name"]), claim_number: text(r["claim_number"]), deductible: num(r["deductible"]), covered: num(r["covered"]) };
}
export const hasInsurance = (i: QuoteInsurance) => !!(i.name.trim() || i.claim_number.trim() || i.deductible > 0 || i.covered > 0);
/** Répartition du total TTC : part réglée par l’assurance et reste à payer par le client. */
export function insuranceSplit(ttc: number, raw: unknown) {
  const i = readInsurance(raw);
  const covered = Math.min(i.covered, Math.max(ttc, 0));
  return { insurance: i, covered, customer: Math.round((ttc - covered) * 100) / 100 };
}

/** Modèle de document PDF ; une valeur vide laisse l’application choisir selon les lignes. */
export const documentModels = ["mecanique", "carrosserie", "pare-brise"] as const;
export type DocumentModel = (typeof documentModels)[number];
export const documentModelLabels: Record<DocumentModel, string> = { mecanique: "Mécanique", carrosserie: "Carrosserie", "pare-brise": "Pare-brise" };
const bodyKinds = ["T1", "T2", "T3", "Peinture", "Ingrédients"];
export function documentModel(lines: Pick<QuoteLine, "kind" | "label">[], template?: string | null): DocumentModel {
  if (documentModels.includes(template as DocumentModel)) return template as DocumentModel;
  if (lines.some((l) => /pare-brise|vitrage|lunette arrière|vitre |toit vitré|calibrage adas|impact/i.test(l.label))) return "pare-brise";
  if (lines.some((l) => bodyKinds.includes(l.kind) || /carrosserie|peinture|débosselage/i.test(l.label))) return "carrosserie";
  return "mecanique";
}
const sectionOrder: Record<DocumentModel, string[]> = {
  mecanique: ["Main-d’œuvre et prestations", "Pièces", "Fournitures et divers", "Remise"],
  carrosserie: ["Main-d’œuvre carrosserie", "Peinture", "Pièces", "Autres prestations", "Remise"],
  "pare-brise": ["Vitrage et fournitures", "Main-d’œuvre et prestations", "Compléments", "Remise"],
};
function sectionOf(l: Pick<QuoteLine, "kind">, model: DocumentModel): string {
  const names = sectionOrder[model];
  if (l.kind === "Remise") return "Remise";
  if (model === "carrosserie") {
    if (["T1", "T2", "T3"].includes(l.kind)) return names[0]!;
    if (l.kind === "Peinture" || l.kind === "Ingrédients") return names[1]!;
    return l.kind === "Pièce" ? names[2]! : names[3]!;
  }
  if (model === "pare-brise") return l.kind === "Pièce" ? names[0]! : l.kind === "Autre" ? names[2]! : names[1]!;
  return l.kind === "Pièce" ? names[1]! : l.kind === "Autre" ? names[2]! : names[0]!;
}
/** Lignes regroupées par rubrique selon le modèle ; l’ordre de saisie est conservé dans chaque rubrique. */
export function documentSections<L extends QuoteLine>(lines: L[], model: DocumentModel): { title: string; lines: L[]; ht: number }[] {
  return sectionOrder[model]
    .map((title) => {
      const own = lines.filter((l) => sectionOf(l, model) === title);
      return { title, lines: own, ht: own.reduce((s, l) => s + cents(l.qty * l.unit_price), 0) / 100 };
    })
    .filter((x) => x.lines.length > 0);
}

export const companySchema = z.object({
  company_name: z.string(),
  address: z.string(),
  legal_form: z.string(),
  capital: z.string(),
  siret: z.string(),
  vat_number: z.string(),
  insurance: z.string(),
});
export type CompanyInfo = z.infer<typeof companySchema>;
export const company: CompanyInfo = {
  company_name: "Carrosserie de Vendeville",
  address: "21 rue de Faches, 59175 Vendeville",
  legal_form: "",
  capital: "",
  siret: "",
  vat_number: "",
  insurance: "",
};
export function companyMissingFields(info: CompanyInfo) {
  const required: { key: keyof CompanyInfo; label: string }[] = [
    { key: "company_name", label: "Société" },
    { key: "address", label: "Adresse" },
    { key: "legal_form", label: "Forme juridique" },
    { key: "capital", label: "Capital" },
    { key: "siret", label: "SIRET" },
    { key: "vat_number", label: "TVA intracommunautaire" },
    { key: "insurance", label: "Assurance professionnelle" },
  ];
  return required.filter(({ key }) => !info[key].trim()).map(({ label }) => label);
}

export type Quote = {
  /** État de la dernière demande de signature en ligne ; lu seulement dans la liste. */
  signature_state?: string | null;
  id: string;
  number: string;
  case_id: string;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  vehicle: string;
  lines: QuoteLine[];
  vat_rate: number;
  status: QuoteStatus;
  accepted_at: string | null;
  accepted_method: string | null;
  accepted_by: string | null;
  accepted_proof_path: string;
  sent_at: string | null;
  sent_by: string | null;
  send_status: string;
  send_error: string;
  send_provider_id: string;
  send_attempted_at: string | null;
  send_attempt_id: string | null;
  send_origin: string;
  created_at: string;
  insurance?: Partial<QuoteInsurance>;
  template?: string;
  /** « complementaire » : travaux ajoutés après la réception. */
  kind?: "initial" | "complementaire";
  version?: number;
  previous_id?: string | null;
  external_reference?: string;
  accepted_name?: string;
  accepted_amount?: number | null;
  closed_reason?: string;
  /** PDF figé à la finalisation : c’est lui qui est envoyé et signé. */
  finalized_at?: string | null;
  final_path?: string;
  final_sha256?: string;
  final_slot?: unknown;
};
/** Contrôle avant finalisation, calculé par la base. */
export type QuoteIssue = { code: string; level: "bloquant" | "avertissement"; message: string; entity?: string; field?: string };
export type Invoice = {
  id: string;
  number: string;
  /** Absent pour une facture émise directement depuis le dossier, sans devis. */
  quote_id: string | null;
  case_id: string;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  vehicle: string;
  lines: QuoteLine[];
  vat_rate: number;
  issued_at: string;
  issuer?: CompanyInfo;
  insurance?: Partial<QuoteInsurance>;
  template?: string;
  mileage?: number | null;
};
/** Facture brouillon : sans numéro, entièrement modifiable ; son émission crée la facture définitive. */
export type InvoiceDraft = {
  id: string;
  case_id: string;
  quote_id: string | null;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  vehicle: string;
  lines: QuoteLine[];
  vat_rate: number;
  insurance?: Partial<QuoteInsurance>;
  template?: string;
  mileage?: number | null;
  created_at: string;
  updated_at: string;
};
export type QuoteInput = {
  case_id: string;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  lines: QuoteLine[];
  vat_rate: number;
  insurance?: QuoteInsurance;
  template?: string;
  /** Factures seulement. */
  mileage?: number | null;
};

export const QUOTE_DAYS = 30;
/** Dernier jour de validité annoncé sur le PDF. */
export function quoteValidUntil(q: Pick<Quote, "created_at">) {
  const d = new Date(q.created_at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + QUOTE_DAYS, 23, 59, 59);
}
/** Un devis accepté à temps reste valable ; seul un devis sans réponse expire. */
export const quoteExpired = (q: Pick<Quote, "created_at" | "status">, now = Date.now()) => ["Brouillon", "Finalisé", "Envoyé"].includes(q.status) && quoteValidUntil(q).getTime() < now;
export const quoteLabel = (q: Pick<Quote, "created_at" | "status">) => (quoteExpired(q) ? "Expiré" : q.status);

/** Lignes libres toujours disponibles ; les prestations tarifées viennent de la grille (src/lib/rates.ts). */
export const freeLineKinds = ["Pièce", "Autre", "Remise"] as const;

export const quoteMentions = [
  "Devis gratuit, valable 30 jours à compter de sa date d’émission.",
  "Les travaux ne débutent qu’après acceptation écrite ou signée du présent devis.",
  "Les pièces remplacées sont tenues à la disposition du client, sauf pièces échangées en échange standard.",
  "Tout travail supplémentaire fera l’objet d’un devis complémentaire.",
];
export const invoiceMentions = [
  "Paiement à réception de la facture. Aucun escompte pour paiement anticipé.",
  "En cas de retard de paiement : pénalités au taux de trois fois le taux d’intérêt légal, et indemnité forfaitaire pour frais de recouvrement de 40 € (clients professionnels, art. L441-10 du Code de commerce).",
];

/** Montant en centimes, sans bruit de virgule flottante (1,005 → 101 centimes). */
const cents = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
/** Total HT d’une ligne, arrondi au centime : c’est ce montant qui est affiché et additionné. */
export const lineTotal = (l: Pick<QuoteLine, "qty" | "unit_price">) => cents(l.qty * l.unit_price) / 100;
export const lineVatRate = (l: Pick<QuoteLine, "vat_rate">, fallback: number) => l.vat_rate ?? fallback;
/** Totaux par taux de TVA : la TVA est arrondie au centime sur la base HT de chaque taux, puis additionnée. */
export function totals(lines: QuoteLine[], vatRate: number) {
  const bases = new Map<number, number>();
  for (const l of lines) {
    const rate = lineVatRate(l, vatRate);
    bases.set(rate, (bases.get(rate) ?? 0) + cents(l.qty * l.unit_price));
  }
  const groups = [...bases].sort((a, b) => a[0] - b[0]).map(([rate, ht]) => ({ rate, ht, vat: cents((ht * rate) / 10000) }));
  const ht = groups.reduce((s, g) => s + g.ht, 0);
  const vat = groups.reduce((s, g) => s + g.vat, 0);
  return {
    ht: ht / 100,
    vat: vat / 100,
    ttc: (ht + vat) / 100,
    rates: groups.map((g) => ({ rate: g.rate, ht: g.ht / 100, vat: g.vat / 100 })),
  };
}
export const rateLabel = (rate: number) => `${String(rate).replace(".", ",")} %`;
/** Emplacements des originaux PDF dans l’espace privé « archives » (accueil et responsable uniquement). */
export const invoiceArchivePath = (number: string) => `factures/${number}.pdf`;
export const quoteArchiveFolder = (number: string) => `devis/${number}`;
/** Coordonnées proposées pour un devis : la fiche client liée au véhicule du dossier, sinon la réception. */
export function quoteContact(c: Case | undefined, registry: Registry) {
  const vehicle = registry.vehicles.find((v) => v.id === c?.vehicle_id);
  const customer = registry.customers.find((x) => x.id === vehicle?.customer_id);
  if (!customer) return { name: c?.client_name ?? "", email: "", address: "", kind: undefined };
  return {
    name: customer.name,
    email: customer.email,
    address: [customer.address, [customer.postal_code, customer.city].filter(Boolean).join(" ")]
      .map((x) => x.trim())
      .filter(Boolean)
      .join(", "),
    kind: customer.kind as string | undefined,
  };
}
export function validateQuote(p: QuoteInput) {
  if (!p.case_id) throw Error("Choisissez le dossier du véhicule");
  if (!p.customer_name.trim()) throw Error("Renseignez le client");
  if (!p.lines.length) throw Error("Ajoutez au moins une ligne");
  // Seule une ligne « Remise » porte un montant négatif.
  for (const l of p.lines)
    if (!l.label.trim() || !(l.qty > 0) || !(l.kind === "Remise" ? l.unit_price <= 0 : l.unit_price >= 0))
      throw Error("Ligne de devis invalide");
  for (const l of p.lines) if (l.cost !== undefined && !(l.cost >= 0)) throw Error("Prix d’achat invalide");
  if (!(p.vat_rate >= 0)) throw Error("Taux de TVA invalide");
  for (const l of p.lines)
    if (l.vat_rate !== undefined && !(l.vat_rate >= 0 && l.vat_rate <= 100)) throw Error("Taux de TVA invalide");
  const t = totals(p.lines, p.vat_rate);
  if (t.ht < 0) throw Error("Le total du devis ne peut pas être négatif");
  if (p.mileage != null && !(Number.isInteger(p.mileage) && p.mileage > 0 && p.mileage <= 9_999_999)) throw Error("Kilométrage invalide");
  if (p.template && !documentModels.includes(p.template as DocumentModel)) throw Error("Modèle de document invalide");
  if (p.insurance) {
    if (!(p.insurance.deductible >= 0) || !(p.insurance.covered >= 0)) throw Error("Montant d’assurance invalide");
    if (p.insurance.covered > t.ttc) throw Error("La prise en charge de l’assurance dépasse le total du devis");
  }
}
export function quoteSendLabel(q: Pick<Quote, "send_status" | "sent_at">) {
  if (q.send_status) return q.send_status;
  return q.sent_at ? "Envoi non vérifié" : "";
}

export type QuoteState = {
  quotes: Quote[];
  invoices: Invoice[];
  seq: { quote: number; invoice: number; draft?: number };
  drafts?: InvoiceDraft[];
};
/** Relevé du dossier ; 0 signifie « non renseigné ». */
export const caseMileage = (cases: Pick<Case, "id" | "mileage">[], id: string) => cases.find((c) => c.id === id)?.mileage || null;
const year = (now: string) => now.slice(0, 4);
const pad = (n: number) => String(n).padStart(4, "0");

export type QuoteAction = "save" | "finalize" | "accept" | "refuse" | "cancel" | "revise" | "external" | "send" | "invoice";
export type QuotePayload = Partial<QuoteInput> & { method?: string; proof_path?: string; name?: string; accepted_at?: string; reason?: string; reference?: string; amount?: string; /** État du devis relu avant finalisation. */ key?: string };
export function quoteDemo(
  s: QuoteState,
  action: QuoteAction,
  id: string | null,
  p: QuotePayload,
  now: string,
  cases: Case[] = [],
): QuoteState {
  const d: QuoteState = structuredClone(s);
  if (action === "save") {
    const input = p as QuoteInput;
    validateQuote(input);
    if (!id) {
      const c = cases.find((c) => c.id === input.case_id);
      if (!c) throw Error("Dossier introuvable");
      d.seq.quote += 1;
      d.quotes.unshift({
        id: `quote-${d.seq.quote}`,
        number: `D-${year(now)}-${pad(d.seq.quote)}`,
        case_id: c.id,
        customer_name: input.customer_name,
        customer_email: input.customer_email,
        customer_address: input.customer_address,
        vehicle: `${c.brand} ${c.model} · ${c.plate}`,
        lines: input.lines,
        vat_rate: input.vat_rate,
        insurance: input.insurance ?? emptyInsurance,
        template: input.template ?? "",
        status: "Brouillon",
        accepted_at: null,
        accepted_method: null,
        accepted_by: null,
        accepted_proof_path: "",
        sent_at: null,
        sent_by: null,
        send_status: "",
        send_error: "",
        send_provider_id: "",
        send_attempted_at: null,
        send_attempt_id: null,
        send_origin: "",
        created_at: now,
      });
      return d;
    }
  }
  const q = d.quotes.find((q) => q.id === id);
  if (!q) throw Error("Devis introuvable");
  if (action === "save") {
    if (q.status !== "Brouillon") throw Error("Seul un devis en brouillon est modifiable");
    const input = p as QuoteInput;
    Object.assign(q, {
      customer_name: input.customer_name,
      customer_email: input.customer_email,
      customer_address: input.customer_address,
      lines: input.lines,
      vat_rate: input.vat_rate,
      insurance: input.insurance ?? emptyInsurance,
      template: input.template ?? q.template ?? "",
    });
  } else if (action === "finalize") {
    if (q.status !== "Brouillon") throw Error(`Ce devis est déjà « ${q.status} »`);
    q.status = "Finalisé";
    q.finalized_at = now;
  } else if (action === "accept") {
    if (q.status === "Brouillon") throw Error("Finalisez le devis avant d’enregistrer l’accord du client");
    if (q.status !== "Finalisé" && q.status !== "Envoyé")
      throw Error("Ce devis ne peut plus recevoir d’accord");
    if (!acceptMethods.includes(p.method as never)) throw Error("Mode d’acceptation invalide");
    q.status = "Accepté";
    q.accepted_at = now;
    q.accepted_method = p.method!;
    q.accepted_by = "demo";
    q.accepted_proof_path = p.proof_path ?? "";
    q.accepted_name = p.name || q.customer_name;
    q.accepted_amount = totals(q.lines, q.vat_rate).ttc;
  } else if (action === "refuse") {
    if (!["Brouillon", "Finalisé", "Envoyé"].includes(q.status))
      throw Error("Ce devis ne peut plus être refusé");
    q.status = "Refusé";
  } else if (action === "cancel") {
    if (!["Brouillon", "Finalisé", "Envoyé", "Accepté"].includes(q.status)) throw Error("Ce devis ne peut plus être annulé");
    if ((p.reason ?? "").trim().length < 3) throw Error("Indiquez le motif de l’annulation");
    q.status = "Annulé";
    q.closed_reason = p.reason!;
  } else if (action === "revise") {
    if (["Facturé", "Remplacé"].includes(q.status)) throw Error("Ce devis ne peut plus être révisé");
    const version = (q.version ?? 1) + 1;
    d.quotes.unshift({ ...structuredClone(q), id: `${q.id}-v${version}`, number: `${q.number.replace(/-V\d+$/, "")}-V${version}`, version, previous_id: q.id, status: "Brouillon", finalized_at: null, accepted_at: null, accepted_method: null, accepted_by: null, accepted_proof_path: "", accepted_name: "", accepted_amount: null, sent_at: null, send_status: "", created_at: now });
    if (["Brouillon", "Finalisé", "Envoyé", "Accepté"].includes(q.status)) q.status = "Remplacé";
  } else if (action === "send") {
    if (["Refusé", "Annulé", "Remplacé"].includes(q.status)) throw Error("Un devis refusé, annulé ou remplacé ne peut pas être envoyé");
    if (q.status === "Brouillon") throw Error("Finalisez le devis avant de l’envoyer");
    if (!q.customer_email.includes("@")) throw Error("Renseignez l’e-mail du client");
    q.sent_at = now;
    q.sent_by = "demo";
    q.send_status = "Mode test";
    q.send_origin = "test";
    q.send_attempted_at = now;
    if (q.status === "Finalisé") q.status = "Envoyé";
  } else if (action === "invoice") {
    if (d.invoices.some((invoice) => invoice.quote_id === q.id)) return d;
    if (q.status !== "Accepté") throw Error("Seul un devis accepté peut être facturé");
    d.seq.invoice += 1;
    d.invoices.unshift({
      id: `invoice-${d.seq.invoice}`,
      number: `F-${year(now)}-${pad(d.seq.invoice)}`,
      quote_id: q.id,
      case_id: q.case_id,
      customer_name: q.customer_name,
      customer_email: q.customer_email,
      customer_address: q.customer_address,
      vehicle: q.vehicle,
      lines: structuredClone(q.lines),
      vat_rate: q.vat_rate,
      issued_at: now,
      issuer: structuredClone(company),
      insurance: readInsurance(q.insurance),
      template: q.template ?? "",
      mileage: caseMileage(cases, q.case_id),
    });
    q.status = "Facturé";
  }
  return d;
}

export function makeQuoteDemo(cases: Case[]): QuoteState {
  let s: QuoteState = { quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } };
  const now = "2026-12-09T09:00:00Z";
  for (const c of cases.filter((c) => !c.quote_validated_at))
    s = quoteDemo(
      s,
      "save",
      null,
      {
        case_id: c.id,
        customer_name: c.client_name,
        customer_email: "client.fictif@example.fr",
        customer_address: "Adresse fictive de démonstration",
        vat_rate: 20,
        lines: [
          { kind: "T1", label: "Main-d’œuvre T1 · dépose et repose", qty: 2.5, unit_price: 95 },
          { kind: "Peinture", label: "Main-d’œuvre peinture", qty: 3, unit_price: 85 },
          { kind: "Ingrédients", label: "Ingrédients peinture", qty: 2, unit_price: 75 },
        ],
      },
      now,
      cases,
    );
  return s;
}

export type DraftAction = "from_quote" | "save" | "delete" | "issue";
/** Démonstration des factures brouillon ; mêmes règles que la fonction `invoice_draft_action` de Lovable Cloud. */
export function draftDemo(
  s: QuoteState,
  action: DraftAction,
  id: string | null,
  p: Partial<QuoteInput>,
  now: string,
  cases: Case[] = [],
): { state: QuoteState; id: string } {
  const d: QuoteState = structuredClone(s);
  const drafts = (d.drafts ??= []);
  const nextId = () => {
    d.seq.draft = (d.seq.draft ?? 0) + 1;
    return `draft-${d.seq.draft}`;
  };
  if (action === "from_quote") {
    const q = d.quotes.find((x) => x.id === id);
    if (!q) throw Error("Devis introuvable");
    if (d.invoices.some((i) => i.quote_id === q.id)) throw Error("Ce devis est déjà facturé");
    const existing = drafts.find((x) => x.quote_id === q.id);
    if (existing) return { state: d, id: existing.id };
    if (q.status !== "Accepté") throw Error("Seul un devis accepté peut être converti en facture");
    const draft: InvoiceDraft = {
      id: nextId(),
      case_id: q.case_id,
      quote_id: q.id,
      customer_name: q.customer_name,
      customer_email: q.customer_email,
      customer_address: q.customer_address,
      vehicle: q.vehicle,
      lines: structuredClone(q.lines),
      vat_rate: q.vat_rate,
      insurance: readInsurance(q.insurance),
      template: q.template ?? "",
      mileage: caseMileage(cases, q.case_id),
      created_at: now,
      updated_at: now,
    };
    drafts.unshift(draft);
    return { state: d, id: draft.id };
  }
  if (action === "save") {
    const input = p as QuoteInput;
    validateQuote(input);
    const fields = {
      customer_name: input.customer_name,
      customer_email: input.customer_email,
      customer_address: input.customer_address,
      lines: input.lines,
      vat_rate: input.vat_rate,
      insurance: input.insurance ?? emptyInsurance,
      updated_at: now,
      ...(input.template !== undefined ? { template: input.template } : {}),
      ...(input.mileage !== undefined ? { mileage: input.mileage } : {}),
    };
    if (!id) {
      const c = cases.find((x) => x.id === input.case_id);
      if (!c) throw Error("Dossier introuvable");
      const draft: InvoiceDraft = { id: nextId(), case_id: c.id, quote_id: null, vehicle: `${c.brand} ${c.model} · ${c.plate}`, mileage: caseMileage(cases, c.id), created_at: now, ...fields };
      drafts.unshift(draft);
      return { state: d, id: draft.id };
    }
    const draft = drafts.find((x) => x.id === id);
    if (!draft) throw Error("Brouillon de facture introuvable");
    Object.assign(draft, fields);
    return { state: d, id: draft.id };
  }
  const draft = drafts.find((x) => x.id === id);
  if (!draft) throw Error("Brouillon de facture introuvable");
  if (action === "issue") {
    const q = draft.quote_id ? d.quotes.find((x) => x.id === draft.quote_id) : undefined;
    if (draft.quote_id) {
      if (d.invoices.some((i) => i.quote_id === draft.quote_id)) throw Error("Ce devis est déjà facturé");
      if (q?.status !== "Accepté") throw Error("Seul un devis accepté peut être facturé");
      q.status = "Facturé";
    }
    d.seq.invoice += 1;
    const invoice: Invoice = {
      id: `invoice-${d.seq.invoice}`,
      number: `F-${year(now)}-${pad(d.seq.invoice)}`,
      quote_id: draft.quote_id,
      case_id: draft.case_id,
      customer_name: draft.customer_name,
      customer_email: draft.customer_email,
      customer_address: draft.customer_address,
      vehicle: draft.vehicle,
      lines: structuredClone(draft.lines),
      vat_rate: draft.vat_rate,
      issued_at: now,
      issuer: structuredClone(company),
      insurance: readInsurance(draft.insurance),
      template: draft.template ?? "",
      mileage: draft.mileage ?? null,
    };
    d.invoices.unshift(invoice);
    d.drafts = drafts.filter((x) => x.id !== draft.id);
    return { state: d, id: invoice.id };
  }
  d.drafts = drafts.filter((x) => x.id !== draft.id);
  return { state: d, id: draft.id };
}
