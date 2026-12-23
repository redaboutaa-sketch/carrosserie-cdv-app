import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, FileUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { importExpertise } from "@/lib/expertise.functions";
import {
  compareReports,
  compareWithRates,
  demoExpertise,
  emptyExpertiseLine,
  expertiseAmount,
  expertiseCategories,
  expertiseIssues,
  expertiseQuoteLines,
  expertiseSchema,
  type ExpertiseCategory,
  type ExpertiseLine,
  type ExpertiseReport,
  type SavedExpertise,
} from "@/lib/expertise";
import type { QuoteInsurance, QuoteLine } from "@/lib/quotes";
import type { ServiceRate } from "@/lib/rates";
import { useWorkshop } from "./workshop-provider";
import { useQuotes } from "./quotes-provider";

const eur = (n: number | null) => (n === null ? "à compléter" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }));
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR");
const read = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v.replace(",", "."))) ? null : Number(v.replace(",", ".")));
const shown = (n: number | null) => (n === null ? "" : String(n));
const lineName = (l: ExpertiseLine) => [l.operation, l.label, l.reference && `réf. ${l.reference}`].filter(Boolean).join(" · ");

/** Import d’un rapport d’expertise : lecture proposée par l’IA, tableau modifiable, comparaison, puis ajout au document. */
export function ExpertisePanel({
  caseId,
  offered,
  vat,
  target,
  onAdd,
  onInsurance,
}: {
  caseId: string;
  offered: ServiceRate[];
  vat: number;
  target: string;
  onAdd: (lines: QuoteLine[]) => void;
  onInsurance: (p: Partial<QuoteInsurance>) => void;
}) {
  const w = useWorkshop(),
    s = useQuotes(),
    qc = useQueryClient();
  const run = useServerFn(importExpertise);
  const input = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<ExpertiseReport | null>(null);
  const [file, setFile] = useState({ path: "", name: "" });
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"expert" | "interne">("expert");
  const saved = useQuery({
    queryKey: ["quotes", "expertises", w.user?.id, caseId],
    enabled: !w.demo && !!w.user && !!caseId,
    queryFn: async ({ signal }) => {
      const r = await supabase.from("expertise_reports").select("*").eq("case_id", caseId).order("created_at").limit(50).abortSignal(signal);
      if (r.error) throw r.error;
      return r.data.map((x) => ({ ...x, data: expertiseSchema.parse(x.data) })) as SavedExpertise[];
    },
  });
  const reports = w.demo ? s.demoExpertises.filter((r) => r.case_id === caseId) : (saved.data ?? []);
  const initial = reports[0];
  const set = (p: Partial<ExpertiseReport>) => setReport((r) => (r ? { ...r, ...p } : r));
  const setLine = (i: number, p: Partial<ExpertiseLine>) =>
    setReport((r) => (r ? { ...r, lines: r.lines.map((l, j) => (j === i ? { ...l, ...p, uncertain: false } : l)) } : r));

  async function upload(f: File) {
    if (f.size > 10 * 1024 * 1024) return void toast.error("Le fichier dépasse 10 Mo");
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["pdf", "jpg", "jpeg", "png", "webp"].includes(ext)) return void toast.error("Importez un PDF ou une image (JPG, PNG, WebP)");
    setBusy(true);
    try {
      const path = `${caseId}/expertises/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const up = await supabase.storage.from("dossiers").upload(path, f, { contentType: f.type || undefined });
      if (up.error) throw Error("Le fichier n’a pas pu être déposé dans le dossier");
      const result = await run({ data: { caseId, path } });
      setFile({ path, name: f.name });
      if (result.report) {
        setReport(result.report);
        toast.success("Rapport lu · vérifiez chaque ligne avant de valider");
      } else {
        // Le fichier reste rattaché au dossier : la saisie manuelle est proposée à la place.
        setReport(expertiseSchema.parse({}));
        toast.warning(result.error ?? "Lecture impossible : saisissez les lignes à la main.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L’import a échoué");
    }
    setBusy(false);
  }

  async function validate() {
    if (!report) return;
    let lines: QuoteLine[];
    try {
      lines = expertiseQuoteLines(report, mode, offered, vat);
    } catch (e) {
      return void toast.error(e instanceof Error ? e.message : "Rapport incomplet");
    }
    setBusy(true);
    try {
      if (w.demo) s.addDemoExpertise(caseId, file.name || "Exemple fictif", report);
      else {
        const { error } = await supabase.rpc("save_expertise_report", {
          p_data: { case_id: caseId, file_path: file.path, file_name: file.name, data: report } as never,
        });
        if (error) throw Error(error.message);
        await qc.invalidateQueries({ queryKey: ["quotes", "expertises"] });
        await qc.invalidateQueries({ queryKey: ["atelier"] });
      }
      onAdd(lines);
      onInsurance({
        ...(report.insurer.trim() ? { name: report.insurer.trim() } : {}),
        ...(report.claim_number.trim() ? { claim_number: report.claim_number.trim() } : {}),
        ...(report.deductible !== null ? { deductible: report.deductible } : {}),
      });
      setReport(null);
      setFile({ path: "", name: "" });
      toast.success(`Rapport validé · ${lines.length} ligne${lines.length > 1 ? "s" : ""} ajoutée${lines.length > 1 ? "s" : ""} ${target}, toutes modifiables`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L’enregistrement du rapport a échoué");
    }
    setBusy(false);
  }

  const issues = report ? expertiseIssues(report) : [];
  const rates = report ? compareWithRates(report, offered) : null;
  const delta = report && initial ? compareReports(initial.data, report) : null;
  return (
    <div className="assistant-panel" role="group" aria-label="Import d’un rapport d’expertise">
      {reports.length > 0 && (
        <div className="expertise-saved">
          <b className="assistant-sub">Rapports déjà validés pour ce dossier</b>
          {reports.map((r) => (
            <div key={r.id}>
              <span>
                {r.kind} · {day(r.created_at)}
                {r.data.report_number ? ` · n° ${r.data.report_number}` : ""} · {r.data.lines.length} lignes
              </span>
              {r.file_path && (
                <button
                  type="button"
                  className="text-button"
                  onClick={async () => {
                    const { data, error } = await supabase.storage.from("dossiers").createSignedUrl(r.file_path, 60);
                    if (error || !data) return void toast.error("Le fichier n’a pas pu être ouvert");
                    window.open(data.signedUrl, "_blank", "noopener");
                  }}
                >
                  Ouvrir le fichier
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {!report && (
        <>
          <p className="form-hint">
            {reports.length
              ? "Importez un rapport complémentaire : ses modifications seront comparées au rapport initial."
              : "Importez le rapport de l’expert (PDF ou photo). L’IA propose une lecture ; rien n’est ajouté sans votre validation, et aucun montant n’est inventé."}
          </p>
          <input
            ref={input}
            type="file"
            hidden
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
          <div className="assistant-tabs">
            {w.demo ? (
              <button type="button" className="button primary small" onClick={() => setReport(demoExpertise(reports.length > 0))}>
                <FileUp size={14} /> Charger un exemple fictif
              </button>
            ) : (
              <button type="button" className="button primary small" disabled={busy || !caseId} onClick={() => input.current?.click()}>
                <FileUp size={14} /> {busy ? "Lecture du rapport…" : "Choisir le rapport (PDF ou image)"}
              </button>
            )}
            <button type="button" className="button secondary small" disabled={busy} onClick={() => setReport(expertiseSchema.parse({}))}>
              Saisir le rapport à la main
            </button>
          </div>
          {w.demo && <p className="form-hint">Démonstration : la lecture d’un vrai document se fait une fois connecté, avec le compte administrateur.</p>}
        </>
      )}
      {report && (
        <>
          <div className="form-grid">
            <label className="form-field">
              <span>Assurance</span>
              <input value={report.insurer} maxLength={120} onChange={(e) => set({ insurer: e.target.value })} />
            </label>
            <label className="form-field">
              <span>Numéro de sinistre</span>
              <input value={report.claim_number} maxLength={80} onChange={(e) => set({ claim_number: e.target.value })} />
            </label>
            <label className="form-field">
              <span>Franchise (€)</span>
              <input type="number" step="0.01" min="0" value={shown(report.deductible)} onChange={(e) => set({ deductible: read(e.target.value) })} />
            </label>
            <label className="form-field">
              <span>Expert et n° de rapport</span>
              <input value={report.expert} maxLength={120} onChange={(e) => set({ expert: e.target.value })} />
            </label>
            <label className="form-field">
              <span>Total HT du rapport (€)</span>
              <input type="number" step="0.01" min="0" value={shown(report.total_ht)} onChange={(e) => set({ total_ht: read(e.target.value) })} />
            </label>
            <label className="form-field">
              <span>Total TTC du rapport (€)</span>
              <input type="number" step="0.01" min="0" value={shown(report.total_ttc)} onChange={(e) => set({ total_ttc: read(e.target.value) })} />
            </label>
          </div>
          {(report.customer_name || report.plate || report.vin) && (
            <p className="form-hint">
              Lu sur le rapport : {[report.customer_name, report.plate, [report.brand, report.model].filter(Boolean).join(" "), report.vin && `VIN ${report.vin}`].filter(Boolean).join(" · ")}. Les
              coordonnées du document restent celles du dossier ; modifiez-les plus haut si besoin.
            </p>
          )}
          <b className="assistant-sub">Lignes du rapport · tout est modifiable</b>
          <div className="expertise-lines expertise-head" aria-hidden="true">
            <span>Type</span>
            <span>Opération</span>
            <span>Désignation</span>
            <span>Référence</span>
            <span>Temps / qté</span>
            <span>Tarif / PU HT</span>
            <span>Total HT</span>
            <span />
          </div>
          {report.lines.map((l, i) => (
            <div className={`expertise-lines${l.uncertain || expertiseAmount(l) === null ? " to-check" : ""}`} key={i}>
              <select aria-label="Type de ligne du rapport" value={l.category} onChange={(e) => setLine(i, { category: e.target.value as ExpertiseCategory })}>
                {expertiseCategories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input aria-label="Opération" value={l.operation} onChange={(e) => setLine(i, { operation: e.target.value })} />
              <input aria-label="Désignation du rapport" value={l.label} onChange={(e) => setLine(i, { label: e.target.value })} />
              <input aria-label="Référence" value={l.reference} onChange={(e) => setLine(i, { reference: e.target.value })} />
              <input aria-label="Temps ou quantité" type="number" step="0.01" min="0" value={shown(l.qty)} onChange={(e) => setLine(i, { qty: read(e.target.value) })} />
              <input aria-label="Tarif ou prix unitaire HT" type="number" step="0.01" min="0" value={shown(l.unit_price)} onChange={(e) => setLine(i, { unit_price: read(e.target.value) })} />
              <input aria-label="Total HT de la ligne" type="number" step="0.01" min="0" value={shown(l.total)} onChange={(e) => setLine(i, { total: read(e.target.value) })} />
              <button type="button" className="icon-button" aria-label="Supprimer la ligne du rapport" onClick={() => set({ lines: report.lines.filter((_, j) => j !== i) })}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button type="button" className="text-button" onClick={() => set({ lines: [...report.lines, { ...emptyExpertiseLine }] })}>
            <Plus size={13} /> Ajouter une ligne
          </button>
          {issues.length > 0 && (
            <div className="expertise-issues" role="status">
              <b>
                <AlertTriangle size={14} /> À vérifier ({issues.length})
              </b>
              <ul>
                {issues.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {rates && rates.rows.length > 0 && (
            <>
              <b className="assistant-sub">Chiffrage de l’expert et tarifs internes</b>
              <table className="rates-table">
                <thead>
                  <tr>
                    <th>Main-d’œuvre</th>
                    <th>Temps</th>
                    <th>Tarif expert</th>
                    <th>Tarif interne</th>
                    <th>Montant expert</th>
                    <th>Montant interne</th>
                    <th>Écart</th>
                  </tr>
                </thead>
                <tbody>
                  {rates.rows.map((x) => (
                    <tr key={x.category}>
                      <td>{x.category}</td>
                      <td>{String(x.hours).replace(".", ",")} h</td>
                      <td>{eur(x.expert_rate)}</td>
                      <td>{x.internal_rate === null ? "absent de la grille" : eur(x.internal_rate)}</td>
                      <td>{eur(x.expert)}</td>
                      <td>{x.internal === null ? "—" : eur(x.internal)}</td>
                      <td>{x.diff === null ? "—" : `${x.diff > 0 ? "+" : ""}${eur(x.diff)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rates.diff !== null && (
                <p className="form-hint">
                  Avec les tarifs internes, la main-d’œuvre s’élève à {rates.diff >= 0 ? "+" : ""}
                  {eur(rates.diff)} HT par rapport au chiffrage de l’expert.
                </p>
              )}
            </>
          )}
          {delta && initial && (
            <div className="expertise-issues neutral">
              <b>Modifications par rapport au rapport initial du {day(initial.created_at)}</b>
              <ul>
                {delta.added.map((l, i) => (
                  <li key={`a${i}`}>Ajoutée : {lineName(l)} · {eur(expertiseAmount(l))}</li>
                ))}
                {delta.removed.map((l, i) => (
                  <li key={`r${i}`}>Retirée : {lineName(l)} · {eur(expertiseAmount(l))}</li>
                ))}
                {delta.changed.map((c, i) => (
                  <li key={`c${i}`}>
                    Modifiée : {lineName(c.after)} · {eur(expertiseAmount(c.before))} → {eur(expertiseAmount(c.after))}
                  </li>
                ))}
                {!delta.added.length && !delta.removed.length && !delta.changed.length && <li>Aucune différence de ligne.</li>}
                {delta.diff_ht !== null && (
                  <li>
                    Total HT : {eur(delta.before_ht)} → {eur(delta.after_ht)} ({delta.diff_ht >= 0 ? "+" : ""}
                    {eur(delta.diff_ht)})
                  </li>
                )}
              </ul>
              <p className="form-hint">Les lignes du rapport complémentaire s’ajoutent au document : retirez ci-dessus celles qui y figurent déjà.</p>
            </div>
          )}
          <fieldset className="expertise-mode">
            <legend>Tarifs à appliquer à la main-d’œuvre</legend>
            <label>
              <input type="radio" name="expertise-mode" checked={mode === "expert"} onChange={() => setMode("expert")} /> Reprendre les tarifs du rapport d’expertise
            </label>
            <label>
              <input type="radio" name="expertise-mode" checked={mode === "interne"} onChange={() => setMode("interne")} /> Appliquer les tarifs internes de la carrosserie
            </label>
          </fieldset>
          <div className="assistant-tabs">
            <button type="button" className="button primary small" disabled={busy} onClick={() => void validate()}>
              Valider le rapport et l’ajouter {target}
            </button>
            <button type="button" className="button secondary small" disabled={busy} onClick={() => setReport(null)}>
              Abandonner
            </button>
          </div>
        </>
      )}
    </div>
  );
}
