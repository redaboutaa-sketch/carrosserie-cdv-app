import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { preparePhoto } from "@/lib/photo";
import { acceptMethods, type QuotePayload } from "@/lib/quotes";
import { useQuotes } from "@/components/quotes-provider";

const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Accord du client sur un devis : qui, quand, comment, et le justificatif. `external` ajoute la référence et le montant. */
export function AcceptQuoteForm({ caseId, customer, external, submit }: { caseId: string; customer: string; external?: boolean; submit: (p: QuotePayload) => Promise<unknown> }) {
  const s = useQuotes();
  const [f, setF] = useState({ method: acceptMethods[0] as string, name: customer, at: localNow(), reference: "", amount: "" });
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));

  async function send() {
    setBusy(true);
    try {
      let proof_path = "";
      if (!DEMO_BUILD) {
        if (!proof) throw new Error("Joignez le justificatif de l’accord");
        const pdf = proof.type === "application/pdf";
        if (pdf && proof.size > 10 * 1024 * 1024) throw new Error("Le justificatif doit faire moins de 10 Mo");
        proof_path = `${caseId}/accord-devis-${crypto.randomUUID()}.${pdf ? "pdf" : "jpg"}`;
        const { error } = await supabase.storage.from("dossiers").upload(proof_path, pdf ? proof : (await preparePhoto(proof)).full, { contentType: pdf ? "application/pdf" : "image/jpeg" });
        if (error) throw new Error("Le justificatif n’a pas pu être envoyé. Vérifiez la connexion puis réessayez.");
      }
      await submit({ method: f.method, name: f.name, accepted_at: new Date(f.at).toISOString(), proof_path, ...(external ? { case_id: caseId, reference: f.reference, amount: f.amount } : {}) }).catch(() => undefined);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L’accord n’a pas pu être enregistré");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="pil-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <div className="form-grid">
        {external && <>
          <label className="form-field"><span>Référence du devis <b>*</b></span><input required maxLength={80} value={f.reference} onChange={(e) => set({ reference: e.target.value })} /></label>
          <label className="form-field"><span>Montant hors taxes (€) <b>*</b></span><input required inputMode="decimal" pattern="\d{1,7}([.,]\d{1,2})?" title="Exemple : 850,00" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
        </>}
        <label className="form-field"><span>Accord donné par <b>*</b></span><input required maxLength={200} value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="form-field"><span>Mode d’accord</span><select aria-label="Mode d’acceptation" value={f.method} onChange={(e) => set({ method: e.target.value })}>{acceptMethods.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label className="form-field"><span>Date et heure de l’accord <b>*</b></span><input type="datetime-local" required max={localNow()} value={f.at} onChange={(e) => set({ at: e.target.value })} /></label>
        <label className="form-field"><span>Justificatif : devis signé, e-mail ou courrier (PDF ou photo){!DEMO_BUILD && <b> *</b>}</span><input type="file" aria-label="Justificatif de l’accord" required={!DEMO_BUILD} accept="application/pdf,image/*" onChange={(e) => setProof(e.target.files?.[0] ?? null)} /></label>
      </div>
      <button className="button primary small" disabled={busy || s.busy || (!DEMO_BUILD && !proof)}><Check size={14} /> {busy ? "Enregistrement…" : "Enregistrer l’accord du client"}</button>
    </form>
  );
}
