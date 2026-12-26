import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CircleCheck, Receipt } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isSupervisor } from "@/lib/roles";
import { billingIssues, billingSchema, insuranceNote } from "@/lib/billing";
import { eur } from "@/lib/parts";
import { insuranceSplit, totals, type Invoice } from "@/lib/quotes";
import { paidTotal, type Payment } from "@/lib/profitability";
import { useWorkshop } from "@/components/workshop-provider";
import { useNames } from "@/components/pilotage/people";
import { ReasonDialog } from "@/components/pilotage/reason-dialog";
import type { Case } from "@/lib/workshop";
import { PaymentForm } from "./payment-form";

export function useBilling(caseId: string) {
  const w = useWorkshop();
  return useQuery({
    queryKey: ["billing", caseId],
    enabled: !DEMO_BUILD && isSupervisor(w.role),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("case_billing", { p_case: caseId });
      if (error) throw new Error(error.message);
      return billingSchema.parse(data);
    },
  });
}

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

/** Factures non émises, reste dû et assurance avant de rendre le véhicule. Une anomalie se confirme avec un motif, sans blocage définitif. */
export function BillingCheck({ c }: { c: Case }) {
  const w = useWorkshop();
  const name = useNames();
  const q = useBilling(c.id);
  const [asking, setAsking] = useState(false);
  if (DEMO_BUILD || !isSupervisor(w.role)) return null;
  if (q.isError) return <p className="form-hint">La situation de facturation n’a pas pu être chargée.</p>;
  const b = q.data;
  if (!b || (!b.anomaly && !b.invoices)) return null;
  const issues = billingIssues(b);
  const insurance = insuranceNote(b);
  if (!issues.length)
    return (
      <div className="dos-note ok"><CircleCheck size={20} /><div><b>Facturation à jour</b><p>{insurance || "Facture émise et réglée par le client."}</p></div></div>
    );
  return (
    <div className={`dos-note ${b.confirmed ? "" : "warn"}`} role="status">
      <AlertTriangle size={20} />
      <div>
        <b>{c.returned_at ? "Facturation à régulariser" : b.confirmed ? "Livraison confirmée malgré la facturation" : "À vérifier avant de rendre le véhicule"}</b>
        <p>{issues.join(" · ")}{insurance ? ` · ${insurance}` : ""}</p>
        {b.confirmation && b.confirmed && <p>{b.confirmation.reason} · {name(b.confirmation.actor_id)}, le {when(b.confirmation.created_at)}</p>}
        {!c.returned_at && !b.confirmed && !isBilling(w.role) && <p>Le service administratif ou l’administrateur doit confirmer la livraison avec un motif.</p>}
      </div>
      {!c.returned_at && !b.confirmed && isBilling(w.role) && <button type="button" className="button secondary small" onClick={() => setAsking(true)}>Confirmer la livraison</button>}
      {asking && (
        <ReasonDialog
          title="Rendre le véhicule malgré la facturation"
          description={`${issues.join(" · ")}. Votre motif et votre nom sont inscrits au dossier ; le solde reste suivi après la livraison.`}
          label="Motif"
          confirm="Confirmer la livraison"
          min={5}
          busy={w.busy}
          onConfirm={async (reason) => {
            try {
              await w.run(() => supabase.rpc("confirm_billing", { p_case: c.id, p_reason: reason }), null, "Livraison confirmée malgré la facturation");
              return true;
            } catch {
              return false;
            }
          }}
          close={() => setAsking(false)}
        />
      )}
    </div>
  );
}

/** Factures et règlements du dossier. Les règlements sont réservés au service administratif et à l’administrateur. */
export function InvoicesPanel({ c }: { c: Case }) {
  const w = useWorkshop();
  const billing = isBilling(w.role);
  const [paying, setPaying] = useState<{ invoice: Invoice; method: string } | null>(null);
  const q = useQuery({
    queryKey: ["billing", c.id, "invoices", billing],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const invoices = await supabase.from("invoices").select("*").eq("case_id", c.id).order("issued_at");
      if (invoices.error) throw new Error(invoices.error.message);
      const ids = invoices.data.map((i) => i.id);
      const payments = billing && ids.length ? await supabase.from("invoice_payments").select("*").in("invoice_id", ids).order("paid_on") : null;
      if (payments?.error) throw new Error(payments.error.message);
      return { invoices: invoices.data as unknown as Invoice[], payments: (payments?.data ?? []) as Payment[] };
    },
  });
  if (DEMO_BUILD) return null;
  if (q.isError) return <p className="form-hint">Les factures n’ont pas pu être chargées.</p>;
  if (!q.data) return <p className="form-hint">Chargement des factures…</p>;
  if (!q.data.invoices.length) return <div className="empty-small">Aucune facture émise pour ce dossier.</div>;
  return (
    <section className="dos-invoices" aria-label="Factures et règlements">
      {q.data.invoices.map((i) => {
        const ttc = totals(i.lines, i.vat_rate).ttc;
        const split = insuranceSplit(ttc, i.insurance);
        const own = q.data.payments.filter((p) => p.invoice_id === i.id);
        const paid = paidTotal(own, i.id);
        const insurance = own.filter((p) => p.method === "Assurance").reduce((s, p) => s + p.amount, 0);
        return (
          <article key={i.id}>
            <header><Receipt size={18} /><b>{i.number}</b><span>{new Date(i.issued_at).toLocaleDateString("fr-FR")}</span><strong>{eur(ttc)}</strong></header>
            {split.covered > 0 && <p>Assurance {split.insurance.name || ""} : {eur(split.covered)}{billing ? ` pris en charge, ${eur(insurance)} reçus` : ""} · part du client : {eur(split.customer)}</p>}
            {billing && (
              <>
                {own.map((p) => <p key={p.id} className="dos-payment">{new Date(p.paid_on).toLocaleDateString("fr-FR")} · {p.method} · {eur(p.amount)}{p.note ? ` · ${p.note}` : ""}</p>)}
                <p><b>{paid >= ttc ? "Facture soldée" : `Reste à encaisser : ${eur(ttc - paid)}`}</b></p>
                <button type="button" className="button secondary small" onClick={() => setPaying({ invoice: i, method: split.covered - insurance > 0 && paid - insurance >= split.customer ? "Assurance" : "Carte" })}>Enregistrer un règlement</button>
              </>
            )}
          </article>
        );
      })}
      {paying && <PaymentForm invoice={paying.invoice} ttc={totals(paying.invoice.lines, paying.invoice.vat_rate).ttc} paid={paidTotal(q.data.payments, paying.invoice.id)} method={paying.method} close={() => setPaying(null)} />}
    </section>
  );
}
