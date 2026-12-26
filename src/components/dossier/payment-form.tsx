import { useState, type FormEvent } from "react";
import { useProfit } from "@/components/profit-provider";
import { Modal } from "@/components/workshop-dialogs";
import { eur } from "@/lib/parts";
import { paymentMethods } from "@/lib/profitability";
import { isoDay } from "@/lib/rates";

/** Règlement d’une facture ; un montant négatif corrige une saisie. La base refuse tout dépassement. */
export function PaymentForm({ invoice, paid, ttc, method = "Carte", close }: { invoice: { id: string; number: string }; paid: number; ttc: number; method?: string; close: () => void }) {
  const p = useProfit();
  const rest = Math.round((ttc - paid) * 100) / 100;
  const [form, setForm] = useState({ amount: rest > 0 ? String(rest) : "", paid_on: isoDay(), method, note: "" });
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await p.act("payment", null, { invoice_id: invoice.id, amount: Number(form.amount.replace(",", ".")), paid_on: form.paid_on, method: form.method, note: form.note });
      close();
    } catch { /* erreur affichée */ }
  }
  return (
    <Modal title={`Règlement · ${invoice.number}`} description={`Total TTC ${eur(ttc)} · déjà réglé ${eur(paid)} · reste dû ${eur(rest)}. Un montant négatif corrige une saisie erronée.`} close={close}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="form-field"><span>Montant TTC</span><input inputMode="decimal" required value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} /></label>
          <label className="form-field"><span>Date du règlement</span><input type="date" required value={form.paid_on} onChange={(e) => setForm((f) => ({ ...f, paid_on: e.target.value }))} /></label>
        </div>
        <label className="form-field"><span>Mode de règlement</span><select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}>{paymentMethods.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label className="form-field"><span>Note (facultatif)</span><input maxLength={300} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} /></label>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={p.busy}>Enregistrer le règlement</button></div>
      </form>
    </Modal>
  );
}
