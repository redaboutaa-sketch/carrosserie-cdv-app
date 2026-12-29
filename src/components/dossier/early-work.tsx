import { useState } from "react";
import { FileCheck2, Paperclip, ShieldQuestion } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isSupervisor } from "@/lib/roles";
import { preparePhoto } from "@/lib/photo";
import { useWorkshop } from "@/components/workshop-provider";
import { useNames } from "@/components/pilotage/people";
import { activePeople, isReceived, type Case } from "@/lib/workshop";

const methods = ["En personne", "Téléphone", "E-mail", "Signature", "Courrier"];
const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Ouvre un fichier privé du dossier dans un nouvel onglet, par un lien valable une minute. */
export async function openCaseFile(path: string) {
  const { data, error } = await supabase.storage.from("dossiers").createSignedUrl(path, 60);
  if (error || !data?.signedUrl) toast.error("Ce fichier est inaccessible");
  else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

/** Accord du client pour un diagnostic ou un démontage avant le devis. Les réparations restent fermées. */
export function EarlyWorkPanel({ c }: { c: Case }) {
  const w = useWorkshop();
  const name = useNames();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ method: methods[0]!, at: "", by: "", notes: "" });
  const [proof, setProof] = useState<File | null>(null);
  if (DEMO_BUILD || !isReceived(c) || c.returned_at || c.quote_validated_at) return null;
  const last = [...(c.authorizations ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const can = isSupervisor(w.role);

  async function submit() {
    try {
      await w.run(
        async () => {
          let proof_path = "";
          if (proof) {
            const pdf = proof.type === "application/pdf";
            if (proof.size > 10 * 1024 * 1024 && pdf) throw new Error("Le justificatif doit faire moins de 10 Mo");
            proof_path = `${c.id}/accord-travaux-${crypto.randomUUID()}.${pdf ? "pdf" : "jpg"}`;
            const { error } = await supabase.storage.from("dossiers").upload(proof_path, pdf ? proof : (await preparePhoto(proof)).full, { contentType: pdf ? "application/pdf" : "image/jpeg" });
            if (error) throw new Error("Le justificatif n’a pas pu être envoyé. Vérifiez la connexion puis réessayez.");
          }
          return supabase.rpc("authorize_early_work", {
            p_case: c.id,
            p_data: { method: f.method, obtained_at: new Date(f.at).toISOString(), collected_by: f.by, notes: f.notes, proof_path },
          });
        },
        null,
        "Accord du client enregistré",
      );
      setOpen(false);
      setProof(null);
    } catch {
      // erreur déjà signalée par le fournisseur
    }
  }

  return (
    <section className={`dos-note ${last ? "ok" : ""}`} aria-label="Travaux avant devis">
      {last ? <FileCheck2 size={20} /> : <ShieldQuestion size={20} />}
      <div>
        <b>{last ? "Diagnostic et démontage autorisés par le client" : "Diagnostic ou démontage avant le devis"}</b>
        {last ? (
          <p>
            {last.method} · le {new Date(last.obtained_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · recueilli par {name(last.collected_by)}
            {last.notes ? ` · ${last.notes}` : ""} · les réparations attendent l’accord sur le devis.
          </p>
        ) : (
          <p>Possible avec l’accord du client. Les réparations attendent l’accord sur le devis.</p>
        )}
        {last?.proof_path && <button type="button" className="text-button" onClick={() => void openCaseFile(last.proof_path)}><Paperclip size={14} /> Voir le justificatif</button>}
        {open && (
          <form className="pil-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <div className="form-grid">
              <label className="form-field"><span>Comment le client a-t-il donné son accord ?</span><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{methods.map((m) => <option key={m}>{m}</option>)}</select></label>
              <label className="form-field"><span>Date et heure <b>*</b></span><input type="datetime-local" required max={localNow()} value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></label>
              <label className="form-field"><span>Accord recueilli par <b>*</b></span><select required value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })}><option value="">Choisir une personne</option>{activePeople(w.data.people).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>
              <label className="form-field"><span>Justificatif, si disponible (photo ou PDF)</span><input type="file" accept="image/*,application/pdf" onChange={(e) => setProof(e.target.files?.[0] ?? null)} /></label>
            </div>
            <label className="form-field"><span>Précision (facultatif)</span><input maxLength={1000} value={f.notes} placeholder="Ex. démontage du pare-chocs, 60 € maximum" onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
            <div className="pil-actions">
              <button type="button" className="button secondary" onClick={() => setOpen(false)}>Annuler</button>
              <button className="button primary" disabled={w.busy}>Enregistrer l’accord</button>
            </div>
          </form>
        )}
      </div>
      {can && !open && <button type="button" className={last ? "text-button" : "button secondary small"} onClick={() => { setF({ method: methods[0]!, at: localNow(), by: w.user?.id ?? "", notes: "" }); setOpen(true); }}>{last ? "Nouvel accord" : "Enregistrer l’accord du client"}</button>}
    </section>
  );
}
