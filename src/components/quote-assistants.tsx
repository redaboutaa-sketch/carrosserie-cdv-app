import { DEMO_BUILD } from "@/lib/demo";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Wrench, Car, GlassWater, Trash2, FileSearch } from "lucide-react";
import { ExpertisePanel } from "./expertise-import";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useWorkshop } from "./workshop-provider";
import { useParts } from "./parts-provider";
import { partSalePrice, type PartRequest } from "@/lib/parts";
import type { QuoteInsurance, QuoteLine } from "@/lib/quotes";
import type { ServiceRate } from "@/lib/rates";
import {
  bodyworkLines,
  findRateByLabel,
  glazingTypes,
  hourlyRatesFor,
  mechanicLines,
  windshieldExtras,
  windshieldLines,
  type HourlyChoice,
  type PartEntry,
} from "@/lib/quote-builders";

const num = (s: string) => {
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const optional = (s: string) => (s.trim() ? num(s) : null);
type Mode = "meca" | "carro" | "vitre" | "expertise";
type Row = { label: string; qty: string; cost: string; price: string; vat_rate?: number };
const emptyRow: Row = { label: "", qty: "1", cost: "", price: "" };

/** Pièces déjà demandées sur les interventions du dossier, pour ne pas les ressaisir. */
function useCaseParts(caseId: string, audience: string, today: string): PartEntry[] {
  const w = useWorkshop(),
    parts = useParts();
  const taskIds = w.data.tasks.filter((t) => t.case_id === caseId).map((t) => t.id);
  const q = useQuery({
    queryKey: ["pieces", "case-requests", w.user?.id, caseId, taskIds.join(",")],
    enabled: !DEMO_BUILD && !!w.user && taskIds.length > 0,
    queryFn: async ({ signal }) => {
      const r = await supabase.from("part_requests").select("*").in("task_id", taskIds).order("created_at").limit(200).abortSignal(signal);
      if (r.error) throw r.error;
      return r.data as unknown as PartRequest[];
    },
  });
  const requests = DEMO_BUILD ? parts.demoData.requests.filter((r) => taskIds.includes(r.task_id)) : (q.data ?? []);
  return requests
    .filter((r) => r.status !== "Refusée" && r.status !== "Annulée")
    .map((r) => {
      const part = parts.parts.find((p) => p.id === r.part_id);
      return {
        label: part ? `${part.sku} · ${part.name}` : [r.designation, r.oem_reference && `OEM ${r.oem_reference}`].filter(Boolean).join(" · "),
        qty: r.quantity,
        cost: part ? part.purchase_price : null,
        price: part ? partSalePrice(part, parts.rules, audience, today) : 0,
        ...(part ? { vat_rate: part.vat_rate } : {}),
      };
    });
}

function RatePicker({
  rates,
  rateKey,
  price,
  change,
}: {
  rates: ServiceRate[];
  rateKey: string;
  price: string;
  change: (key: string, price: string) => void;
}) {
  return (
    <>
      <label className="form-field">
        <span>Tarif horaire appliqué</span>
        <select
          value={rateKey}
          onChange={(e) => {
            const r = rates.find((x) => x.service_key === e.target.value);
            change(e.target.value, r ? String(r.price) : price);
          }}
        >
          <option value="">Tarif libre (hors grille)</option>
          {rates.map((r) => (
            <option key={r.service_key} value={r.service_key}>
              {r.label} · {r.category}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field">
        <span>Tarif horaire HT (€)</span>
        <input type="number" step="0.01" min="0" value={price} onChange={(e) => change(rateKey, e.target.value)} />
      </label>
    </>
  );
}
const choice = (rates: ServiceRate[], key: string, price: string, fallback: string): HourlyChoice => {
  const r = rates.find((x) => x.service_key === key);
  return { kind: r?.service_key ?? "Autre", label: r?.label ?? fallback, price: num(price), vat_rate: r?.vat_rate ?? 20 };
};

export function QuoteAssistants({
  caseId,
  offered,
  audience,
  today,
  onAdd,
  onInsurance,
  vat,
  target,
  initialMode,
}: {
  caseId: string;
  offered: ServiceRate[];
  audience: string;
  today: string;
  onAdd: (lines: QuoteLine[]) => void;
  /** Assurance, sinistre et franchise lus sur un rapport d’expertise. */
  onInsurance: (p: Partial<QuoteInsurance>) => void;
  vat: number;
  /** « au devis » ou « à la facture ». */
  target: string;
  initialMode?: string | undefined;
}) {
  const [mode, setMode] = useState<Mode | null>(initialMode === "expertise" ? "expertise" : null);
  const caseParts = useCaseParts(caseId, audience, today);
  const add = (build: () => QuoteLine[]) => {
    try {
      const lines = build();
      onAdd(lines);
      setMode(null);
      toast.success(`${lines.length} ligne${lines.length > 1 ? "s" : ""} ajoutée${lines.length > 1 ? "s" : ""} au devis · tout reste modifiable`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Formulaire incomplet");
    }
  };
  const tabs: { id: Mode; label: string; icon: typeof Wrench }[] = [
    { id: "meca", label: "Mécanique", icon: Wrench },
    { id: "carro", label: "Carrosserie", icon: Car },
    { id: "vitre", label: "Pare-brise", icon: GlassWater },
    { id: "expertise", label: "Importer une expertise", icon: FileSearch },
  ];
  return (
    <div className="assistant">
      <div className="form-section-title">Génération rapide</div>
      <div className="assistant-tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`button ${mode === t.id ? "primary" : "secondary"} small`}
            aria-pressed={mode === t.id}
            onClick={() => setMode(mode === t.id ? null : t.id)}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </div>
      {mode === "meca" && <Mechanic offered={offered} caseParts={caseParts} add={add} />}
      {mode === "carro" && <Bodywork offered={offered} add={add} />}
      {mode === "vitre" && <Windshield offered={offered} add={add} />}
      {mode === "expertise" && <ExpertisePanel caseId={caseId} offered={offered} vat={vat} target={target} onAdd={onAdd} onInsurance={onInsurance} />}
    </div>
  );
}

type AddFn = (build: () => QuoteLine[]) => void;

function Mechanic({ offered, caseParts, add }: { offered: ServiceRate[]; caseParts: PartEntry[]; add: AddFn }) {
  const rates = hourlyRatesFor(offered, "Mécanique");
  const preset = rates.find((r) => r.category === "Mécanique");
  const [nature, setNature] = useState("");
  const [hours, setHours] = useState("");
  const [rateKey, setRateKey] = useState(preset?.service_key ?? "");
  const [price, setPrice] = useState(preset ? String(preset.price) : "");
  const [rows, setRows] = useState<Row[]>([]);
  const [supplies, setSupplies] = useState("");
  const [discount, setDiscount] = useState("");
  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="assistant-panel" role="group" aria-label="Devis mécanique">
      {!preset && (
        <p className="form-hint">
          Aucun tarif horaire « Mécanique » dans la grille : choisissez un tarif existant ou saisissez-le. Vous pouvez l’ajouter dans Paramètres → Tarifs et prestations.
        </p>
      )}
      <div className="form-grid">
        <label className="form-field">
          <span>Nature de l’intervention</span>
          <input value={nature} maxLength={120} onChange={(e) => setNature(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Temps de main-d’œuvre prévu (h)</span>
          <input type="number" step="0.1" min="0" value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
        <RatePicker rates={rates} rateKey={rateKey} price={price} change={(k, p) => { setRateKey(k); setPrice(p); }} />
      </div>
      <b className="assistant-sub">Pièces</b>
      {rows.length > 0 && (
        <div className="assistant-parts assistant-head" aria-hidden="true">
          <span>Désignation</span>
          <span>Qté</span>
          <span>Achat HT</span>
          <span>Vente HT</span>
          <span />
        </div>
      )}
      {rows.map((r, i) => (
        <div className="assistant-parts" key={i}>
          <input aria-label="Désignation de la pièce" value={r.label} onChange={(e) => set(i, { label: e.target.value })} />
          <input aria-label="Quantité de la pièce" type="number" step="0.1" min="0.1" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} />
          <input aria-label="Prix d’achat HT de la pièce" type="number" step="0.01" min="0" value={r.cost} onChange={(e) => set(i, { cost: e.target.value })} />
          <input aria-label="Prix de vente HT de la pièce" type="number" step="0.01" min="0" value={r.price} onChange={(e) => set(i, { price: e.target.value })} />
          <button type="button" className="icon-button" aria-label="Retirer la pièce" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="quote-actions">
        <button type="button" className="text-button" onClick={() => setRows((rs) => [...rs, emptyRow])}>
          + Ajouter une pièce
        </button>
        {caseParts.length > 0 && (
          <button
            type="button"
            className="text-button"
            onClick={() =>
              setRows((rs) => [
                ...rs,
                ...caseParts.map((p) => ({
                  label: p.label,
                  qty: String(p.qty),
                  cost: p.cost === null ? "" : String(p.cost),
                  price: p.price ? String(p.price) : "",
                  ...(p.vat_rate !== undefined ? { vat_rate: p.vat_rate } : {}),
                })),
              ])
            }
          >
            + Reprendre les {caseParts.length} pièce{caseParts.length > 1 ? "s" : ""} du dossier atelier
          </button>
        )}
      </div>
      <div className="form-grid">
        <label className="form-field">
          <span>Fournitures et consommables HT (€)</span>
          <input type="number" step="0.01" min="0" value={supplies} onChange={(e) => setSupplies(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Remise HT (€)</span>
          <input type="number" step="0.01" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </label>
      </div>
      <button
        type="button"
        className="button primary small"
        onClick={() =>
          add(() =>
            mechanicLines({
              nature,
              hours: num(hours),
              rate: choice(rates, rateKey, price, "Main-d’œuvre mécanique"),
              parts: rows.map((r) => ({
                label: r.label,
                qty: num(r.qty),
                cost: optional(r.cost),
                price: num(r.price),
                ...(r.vat_rate !== undefined ? { vat_rate: r.vat_rate } : {}),
              })),
              supplies: num(supplies),
              discount: num(discount),
              vat_rate: 20,
            }),
          )
        }
      >
        Ajouter au devis
      </button>
    </div>
  );
}

function Bodywork({ offered, add }: { offered: ServiceRate[]; add: AddFn }) {
  const rates = offered.filter((r) => r.pricing === "Horaire" && r.category === "Carrosserie");
  const [hours, setHours] = useState<Record<string, string>>({});
  const [discount, setDiscount] = useState("");
  return (
    <div className="assistant-panel" role="group" aria-label="Devis carrosserie">
      {rates.length === 0 && <p className="form-hint">Aucun tarif horaire « Carrosserie » actif dans la grille.</p>}
      <div className="assistant-extras">
        {rates.map((r) => (
          <label className="form-field" key={r.service_key}>
            <span>
              {r.label} (h) · {String(r.price).replace(".", ",")} € HT/h
            </span>
            <input
              type="number"
              step="0.1"
              min="0"
              value={hours[r.service_key] ?? ""}
              onChange={(e) => setHours((h) => ({ ...h, [r.service_key]: e.target.value }))}
            />
          </label>
        ))}
        <label className="form-field">
          <span>Remise HT (€)</span>
          <input type="number" step="0.01" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </label>
      </div>
      <p className="form-hint">Les pièces s’ajoutent ensuite depuis le catalogue, sous les lignes du devis.</p>
      <button
        type="button"
        className="button primary small"
        onClick={() => add(() => bodyworkLines(rates, Object.fromEntries(Object.entries(hours).map(([k, v]) => [k, num(v)])), num(discount)))}
      >
        Ajouter au devis
      </button>
    </div>
  );
}

function Windshield({ offered, add }: { offered: ServiceRate[]; add: AddFn }) {
  const rates = hourlyRatesFor(offered, "Pare-brise");
  const preset = rates.find((r) => r.category === "Pare-brise");
  const [glazing, setGlazing] = useState<string>(glazingTypes[0]);
  const [brand, setBrand] = useState("");
  const [oem, setOem] = useState("");
  const [aftermarket, setAftermarket] = useState("");
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [hours, setHours] = useState("");
  const [rateKey, setRateKey] = useState(preset?.service_key ?? "");
  const [ratePrice, setRatePrice] = useState(preset ? String(preset.price) : "");
  const priced = offered.filter((r) => r.pricing !== "Horaire");
  const [extras, setExtras] = useState<Record<string, string>>({});
  return (
    <div className="assistant-panel" role="group" aria-label="Devis pare-brise">
      <div className="form-grid">
        <label className="form-field">
          <span>Type de vitrage</span>
          <select value={glazing} onChange={(e) => setGlazing(e.target.value)}>
            {glazingTypes.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Marque du vitrage</span>
          <input value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Référence OEM</span>
          <input value={oem} maxLength={60} onChange={(e) => setOem(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Référence équipementier</span>
          <input value={aftermarket} maxLength={60} onChange={(e) => setAftermarket(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Prix d’achat du vitrage HT (€)</span>
          <input type="number" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Prix de vente du vitrage HT (€)</span>
          <input type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Temps de dépose et repose (h)</span>
          <input type="number" step="0.1" min="0" value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
        <span />
        <RatePicker rates={rates} rateKey={rateKey} price={ratePrice} change={(k, p) => { setRateKey(k); setRatePrice(p); }} />
      </div>
      <b className="assistant-sub">Prestations et fournitures (laisser vide si non concerné)</b>
      <div className="assistant-extras">
        {windshieldExtras.map((label) => {
          const rate = findRateByLabel(priced, label, "Pare-brise");
          return (
            <label className="form-field" key={label}>
              <span>
                {label} HT (€){rate ? ` · grille ${String(rate.price).replace(".", ",")} €` : ""}
              </span>
              <span className="assistant-inline">
                <input type="number" step="0.01" min="0" value={extras[label] ?? ""} onChange={(e) => setExtras((x) => ({ ...x, [label]: e.target.value }))} />
                {rate && (
                  <button type="button" className="text-button" onClick={() => setExtras((x) => ({ ...x, [label]: String(rate.price) }))}>
                    Tarif grille
                  </button>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <p className="form-hint">L’assurance (franchise, prise en charge, reste à payer) se renseigne plus bas, dans la rubrique Assurance du devis.</p>
      <button
        type="button"
        className="button primary small"
        onClick={() =>
          add(() =>
            windshieldLines({
              glazing,
              brand,
              oem,
              aftermarket,
              cost: optional(cost),
              price: num(price),
              hours: num(hours),
              rate: choice(rates, rateKey, ratePrice, "Dépose et repose du vitrage"),
              extras: windshieldExtras.map((label) => {
                const rate = findRateByLabel(priced, label, "Pare-brise");
                const value = num(extras[label] ?? "");
                return rate && value === rate.price
                  ? { label, price: value, kind: rate.service_key, vat_rate: rate.vat_rate }
                  : { label, price: value };
              }),
              vat_rate: 20,
            }),
          )
        }
      >
        Ajouter au devis
      </button>
    </div>
  );
}
