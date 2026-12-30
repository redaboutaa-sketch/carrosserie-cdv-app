import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isOffice } from "@/lib/roles";
import type { Customer } from "@/lib/registry";
import { dateTime } from "@/lib/inspections";
import { useWorkshop } from "./workshop-provider";
import { useNames } from "./pilotage/people";

type Match = { id: string; name: string; phone: string; email: string; reasons: string[] };

/** État de l’adresse e-mail : renseignée, vérifiée par un code de signature, ou rejetée. */
export function EmailState({ c }: { c: Customer }) {
  const w = useWorkshop(), qc = useQueryClient();
  const verified = useQuery({
    queryKey: ["registry", "email", c.id, c.email],
    enabled: !DEMO_BUILD && !!c.email && isOffice(w.role),
    queryFn: async () => {
      const { data, error } = await supabase.from("signature_requests").select("id").ilike("signer_email", c.email.replace(/([\\%_])/g, "\\$1")).not("verified_at", "is", null).limit(1);
      if (error) throw error;
      return data.length > 0;
    },
  });
  if (DEMO_BUILD || !c.email) return null;
  const mark = async (rejected: boolean) => {
    const { error } = await supabase.rpc("set_email_rejected", { p_customer: c.id, p_rejected: rejected });
    if (error) toast.error(error.message);
    else await qc.invalidateQueries({ queryKey: ["registry"] });
  };
  return (
    <p className="qd-hint">
      E-mail : <b>{c.email_rejected_at ? "rejeté, à corriger" : verified.data ? "vérifié par un code" : "renseigné, pas encore vérifié"}</b>{" "}
      {isOffice(w.role) && <button type="button" className="text-button" onClick={() => void mark(!c.email_rejected_at)}>{c.email_rejected_at ? "L’adresse fonctionne de nouveau" : "Signaler un message non distribué"}</button>}
    </p>
  );
}

export function RegistryHistory({ customer, vehicle }: { customer?: string | undefined; vehicle?: string | undefined }) {
  const name = useNames();
  const q = useQuery({
    queryKey: ["registry", "events", customer, vehicle],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const { data, error } = await supabase.from("registry_events").select("id,title,created_at,actor_id").eq(vehicle ? "vehicle_id" : "customer_id", (vehicle ?? customer)!).order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data;
    },
  });
  if (!q.data?.length) return null;
  return (
    <details className="section-card pil-more">
      <summary>Historique de la fiche ({q.data.length})</summary>
      <ul className="qd-list">{q.data.map((e) => <li key={e.id}><div>{e.title}<p>{dateTime(e.created_at)}{e.actor_id ? ` · ${name(e.actor_id)}` : ""}</p></div></li>)}</ul>
    </details>
  );
}

/** Doublons possibles. La fusion est décidée par l’administrateur ; la fiche écartée est conservée. */
export function CustomerTwins({ c, open }: { c: Customer; open: (id: string) => void }) {
  const w = useWorkshop(), qc = useQueryClient();
  const [drop, setDrop] = useState<Match | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["registry", "twins", c.id, c.phone, c.email, c.siret, c.name],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("customer_matches", { p_data: { name: c.name, phone: c.phone, email: c.email, siret: c.siret, company: c.company }, p_id: c.id });
      if (error) throw error;
      return data as unknown as Match[];
    },
  });
  if (!q.data?.length) return null;
  const merge = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("merge_customers", { p_keep: c.id, p_drop: drop!.id, p_reason: reason });
    setBusy(false);
    if (error) return void toast.error(error.message);
    setDrop(null);
    toast.success("Fiches fusionnées");
    await Promise.all([["registry"], ["vehicle-history"], ["atelier"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  };
  return (
    <section className="section-card">
      <div className="section-heading"><h2>Doublons possibles</h2><span className="count-chip">{q.data.length}</span></div>
      <ul className="qd-list">
        {q.data.map((m) => (
          <li key={m.id}><div><b>{m.name}</b><p>Même {m.reasons.join(", ")}</p></div>
            <button type="button" className="button secondary small" onClick={() => open(m.id)}>Ouvrir</button>
            {isAdmin(w.role) && <button type="button" className="button secondary small" onClick={() => setDrop(m)}>Fusionner ici</button>}
          </li>
        ))}
      </ul>
      {drop && (
        <form className="qd-sub" onSubmit={(e) => { e.preventDefault(); void merge(); }}>
          <p>Les véhicules et dossiers de « {drop.name} » passeront sur la fiche de « {c.name} ». Les devis et factures déjà émis ne changent pas. La fusion ne s’annule pas.</p>
          <label className="form-field"><span>Motif de la fusion <b>*</b></span><input required minLength={5} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setDrop(null)}>Annuler</button><button className="button primary" disabled={busy || reason.trim().length < 5}>Fusionner les fiches</button></div>
        </form>
      )}
    </section>
  );
}
