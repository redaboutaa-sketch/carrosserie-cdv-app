import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive } from "lucide-react";
import { toast } from "sonner";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isOffice } from "@/lib/roles";
import { supabase } from "@/lib/supabase";
import type { Tables } from "@/integrations/supabase/types";
import { ReasonDialog } from "./pilotage/reason-dialog";
import { useWorkshop } from "./workshop-provider";

type Policy = Tables<"retention_policies">;
/** Durées de conservation : elles documentent la politique de l’entreprise, l’application ne supprime rien d’elle-même. */
export function RetentionSettings() {
  const w = useWorkshop(), qc = useQueryClient();
  const policies = useQuery({
    queryKey: ["settings", "retention", w.user?.id],
    enabled: !DEMO_BUILD && !!w.user && isOffice(w.role),
    queryFn: async ({ signal }) => {
      const r = await supabase.from("retention_policies").select("*").order("kind").abortSignal(signal);
      if (r.error) throw r.error;
      return r.data;
    },
  });
  const save = useMutation({
    mutationFn: async (p: { kind: string; years: number; basis: string; validated: boolean }) => {
      const { error } = await supabase.rpc("save_retention", { p_kind: p.kind, p_years: p.years, p_basis: p.basis, p_validated: p.validated });
      if (error) throw new Error(error.message);
      await qc.invalidateQueries({ queryKey: ["settings", "retention"] });
    },
    onSuccess: () => toast.success("Durée de conservation enregistrée"),
    onError: (e) => toast.error(e.message),
  });
  if (DEMO_BUILD || !isOffice(w.role)) return null;
  return (
    <section className="section-card">
      <h2><Archive size={18} /> Conservation des documents</h2>
      <p>Durées à faire valider par l’entreprise. Aucun document n’est supprimé automatiquement, quelle que soit la durée indiquée.</p>
      {policies.isError && <p className="warning-text">Les durées sont momentanément inaccessibles.</p>}
      {policies.data?.map((p) => <PolicyRow key={`${p.kind}-${p.years}-${p.validated_at}`} p={p} canEdit={isAdmin(w.role)} busy={save.isPending} save={(v) => save.mutate({ kind: p.kind, ...v })} />)}
    </section>
  );
}

function PolicyRow({ p, canEdit, busy, save }: { p: Policy; canEdit: boolean; busy: boolean; save: (v: { years: number; basis: string; validated: boolean }) => void }) {
  const [years, setYears] = useState(p.years), [basis, setBasis] = useState(p.basis), [validated, setValidated] = useState(!!p.validated_at);
  return (
    <form className="quote-review" onSubmit={(e) => { e.preventDefault(); save({ years, basis, validated }); }}>
      <div className="quote-review-head"><b>{p.label}</b><span className={`badge ${p.validated_at ? "success" : "warning"}`}>{p.validated_at ? "Validée" : "Provisoire"}</span></div>
      <div className="form-grid">
        <label className="form-field"><span>Durée (années)</span><input type="number" min={1} max={50} required value={years} disabled={!canEdit} onChange={(e) => setYears(Number(e.target.value))} /></label>
        <label className="form-field"><span>Justification</span><input value={basis} maxLength={500} disabled={!canEdit} onChange={(e) => setBasis(e.target.value)} /></label>
      </div>
      {canEdit && <div className="quote-actions"><label className="quote-review-check"><input type="checkbox" checked={validated} onChange={(e) => setValidated(e.target.checked)} /> Durée validée par l’entreprise</label><button className="button secondary small" disabled={busy}>Enregistrer</button></div>}
    </form>
  );
}

/** Litige : les pièces du dossier se conservent au-delà de la durée prévue. */
export function LegalHold({ caseId }: { caseId: string }) {
  const w = useWorkshop(), qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const hold = useQuery({
    queryKey: ["atelier", "legal-hold", w.user?.id, caseId],
    enabled: !DEMO_BUILD && !!w.user && isOffice(w.role),
    queryFn: async ({ signal }) => {
      const r = await supabase.from("legal_holds").select("reason,created_at").eq("case_id", caseId).is("released_at", null).abortSignal(signal).maybeSingle();
      if (r.error) throw r.error;
      return r.data;
    },
  });
  const set = useMutation({
    mutationFn: async (reason: string) => {
      const { error } = await supabase.rpc("set_legal_hold", { p_case: caseId, p_reason: reason });
      if (error) throw new Error(error.message);
      await qc.invalidateQueries({ queryKey: ["atelier"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (DEMO_BUILD || (!hold.data && !isAdmin(w.role)) || hold.isLoading) return null;
  return (
    <div className="quote-actions">
      {hold.data && <span className="form-hint">Conservation prolongée depuis le {new Date(hold.data.created_at).toLocaleDateString("fr-FR")} : {hold.data.reason}</span>}
      {isAdmin(w.role) && (hold.data
        ? <button className="text-button" disabled={set.isPending} onClick={() => window.confirm("Lever la conservation prolongée de ce dossier ?") && set.mutate("")}>Lever la mesure</button>
        : <button className="text-button" disabled={set.isPending} onClick={() => setAsking(true)}>Conserver en cas de litige</button>)}
      {asking && <ReasonDialog title="Conservation prolongée" description="Les pièces de ce dossier devront être conservées tant que la mesure n’est pas levée." label="Motif" confirm="Conserver ce dossier" suggestions={["Litige client", "Litige assurance", "Expertise en cours"]} busy={set.isPending} onConfirm={(reason) => set.mutateAsync(reason).then(() => true, () => false)} close={() => setAsking(false)} />}
    </div>
  );
}
