import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DEMO_BUILD } from "@/lib/demo";
import { supabase } from "@/lib/supabase";
import { documentBlob } from "@/lib/quote-pdf";
import { companySchema, quoteValidUntil, totals, type CompanyInfo, type Quote, type QuoteIssue } from "@/lib/quotes";
import { PdfPreviewButton } from "./pdf-preview";
import { FixLink } from "./dossier/quality-panel";
import { useQuotes } from "./quotes-provider";
import { useWorkshop } from "./workshop-provider";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
type Review = { issues: QuoteIssue[]; quote: Quote; key: string; issuer: CompanyInfo };

/** PDF du devis : le fichier figé à la finalisation s’il existe, sinon une mise en page du contenu actuel. */
export async function quoteBlob(q: Quote, issuer: CompanyInfo, draft: boolean) {
  const name = `Devis-${q.number}.pdf`;
  if (q.final_path && !q.accepted_at) {
    const { data, error } = await supabase.storage.from("archives").download(q.final_path);
    if (error) throw error;
    return { blob: data, name };
  }
  return { ...(await documentBlob({ ...q, type: "Devis", date: q.created_at, accepted: q.accepted_at, draft }, issuer)), name };
}

/** Relecture obligatoire d’un brouillon : la base contrôle le devis, puis son PDF est figé. */
export function FinalizePanel({ q, edit }: { q: Quote; edit: () => void }) {
  const s = useQuotes(), w = useWorkshop();
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const review = useQuery<Review>({
    queryKey: ["quotes", "finalization", w.user?.id, q.id],
    enabled: open,
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      if (DEMO_BUILD) return { issues: [], quote: q, key: "", issuer: s.company };
      const { data, error } = await supabase.rpc("quote_finalization", { p_quote: q.id }).abortSignal(signal);
      if (error) throw error;
      const r = data as unknown as Review;
      return { ...r, issuer: companySchema.parse(r.issuer) };
    },
  });
  const r = review.data;
  const blocking = r?.issues.filter((i) => i.level === "bloquant") ?? [];
  const warnings = r?.issues.filter((i) => i.level === "avertissement") ?? [];
  const t = r && totals(r.quote.lines, r.quote.vat_rate);
  const close = () => {
    setOpen(false);
    setChecked(false);
  };
  return (
    <div className="quote-review">
      <b>Finalisation du devis</b>
      <p className="form-hint">Un brouillon ne peut être ni envoyé, ni signé, ni accepté. Finalisez-le quand son contenu est définitif : le PDF est alors figé et conservé. Une modification ultérieure passera par une nouvelle version.</p>
      <div className="quote-actions">
        <button className="button primary" disabled={s.busy} onClick={() => setOpen(true)}><FileCheck size={14} /> Finaliser le devis</button>
      </div>
      {open && (
        <Dialog open onOpenChange={(o) => !o && !s.busy && close()}>
          <DialogContent className="quote-dialog">
            <DialogTitle>Finaliser le devis {q.number}</DialogTitle>
            <DialogDescription>Vérifiez le devis : son contenu ne sera plus modifiable.</DialogDescription>
            {review.isFetching ? <p className="form-hint">Vérification du devis…</p> : review.isError || !r || !t ? <p className="warning-text">La vérification est momentanément indisponible.</p> : (
              <>
                <table className="quote-lines"><tbody>
                  {([
                    ["Version", String(r.quote.version ?? 1)],
                    ["Client", r.quote.customer_name],
                    ["Adresse e-mail", r.quote.customer_email || "Non renseignée"],
                    ["Adresse", r.quote.customer_address || "Non renseignée"],
                    ["Véhicule", r.quote.vehicle],
                    ["Prestations", `${r.quote.lines.length} ligne${r.quote.lines.length > 1 ? "s" : ""}`],
                    ["Total HT", eur(t.ht)],
                    ["TVA", eur(t.vat)],
                    ["Total TTC", eur(t.ttc)],
                    ["Valable jusqu’au", quoteValidUntil(r.quote).toLocaleDateString("fr-FR")],
                  ] as const).map(([k, v]) => <tr key={k}><td>{k}</td><td><b>{v}</b></td></tr>)}
                </tbody></table>
                {blocking.length > 0 && (
                  <div className="alert-box" role="alert">
                    <div>
                      <b>Impossible de finaliser le devis : {blocking.length === 1 ? "une information doit être complétée" : `${blocking.length} informations doivent être complétées`}</b>
                      <ul>{blocking.map((i) => <li key={i.code}>{i.message} {i.entity ? <FixLink issue={i} caseId={q.case_id} done={close} /> : <button className="text-button" onClick={() => { close(); edit(); }}>Modifier le devis</button>}</li>)}</ul>
                    </div>
                  </div>
                )}
                {warnings.length > 0 && <div className="form-hint"><b>À vérifier</b><ul>{warnings.map((i) => <li key={i.code}>{i.message}</li>)}</ul></div>}
                <div className="quote-actions">
                  <PdfPreviewButton label="Aperçu du PDF" build={() => documentBlob({ ...r.quote, type: "Devis", date: r.quote.created_at, accepted: null, onSignatureSlot: () => undefined }, r.issuer)} />
                </div>
                <label className="quote-review-check"><input type="checkbox" checked={checked} disabled={blocking.length > 0} onChange={(e) => setChecked(e.target.checked)} /> J’ai vérifié le client, le véhicule, les prestations, les montants et les conditions.</label>
                <div className="quote-actions">
                  <button className="button secondary" disabled={s.busy} onClick={close}>Retour</button>
                  <button className="button primary" disabled={s.busy || !checked || blocking.length > 0} onClick={() => s.act("finalize", q.id, { key: r.key }).then(close, () => { setChecked(false); void review.refetch(); })}>
                    <FileCheck size={14} /> {s.busy ? "Finalisation en cours…" : "Finaliser le devis"}
                  </button>
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
