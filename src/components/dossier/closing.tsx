import { useState } from "react";
import { Archive, CircleCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isBilling } from "@/lib/roles";
import { isReceived, quoteAccepted, type Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";
import { useNames } from "@/components/pilotage/people";
import { ReasonDialog } from "@/components/pilotage/reason-dialog";

export function useClosing() {
  const w = useWorkshop();
  return async (caseId: string, note = "") => {
    try {
      await w.run(() => supabase.rpc("close_case", { p_case: caseId, p_note: note }), null, "Dossier clôturé");
      return true;
    } catch {
      return false;
    }
  };
}

/** Clôture administrative et financière, après la restitution du véhicule. */
export function CloseButton({ caseId, clear }: { caseId: string; clear: boolean }) {
  const w = useWorkshop();
  const close = useClosing();
  const [asking, setAsking] = useState(false);
  if (DEMO_BUILD || !isBilling(w.role) || (!clear && !isAdmin(w.role))) return null;
  return (
    <>
      <button type="button" className={`button ${clear ? "primary" : "secondary"} small`} disabled={w.busy} onClick={() => (clear ? void close(caseId) : setAsking(true))}><Archive size={15} /> {clear ? "Clôturer le dossier" : "Clôturer malgré le solde"}</button>
      {asking && <ReasonDialog title="Clôturer malgré la facturation" description="Il reste une facture ou une somme à régulariser. Le dossier sortira du suivi administratif ; votre motif et votre nom y seront inscrits." label="Motif" confirm="Clôturer le dossier" min={5} busy={w.busy} onConfirm={(reason) => close(caseId, reason)} close={() => setAsking(false)} />}
    </>
  );
}

export function ClosingPanel({ c, clear }: { c: Case; clear: boolean }) {
  const w = useWorkshop();
  const name = useNames();
  if (DEMO_BUILD || !c.returned_at) return null;
  if (c.closed_at)
    return (
      <section className="dos-note ok"><CircleCheck size={20} />
        <div><b>Dossier clôturé</b><p>Le {new Date(c.closed_at).toLocaleDateString("fr-FR")}{c.closed_by ? ` par ${name(c.closed_by)}` : ""}{c.closing_note ? ` · ${c.closing_note}` : ""}</p></div>
        {isBilling(w.role) && <button type="button" className="text-button" disabled={w.busy} onClick={() => void w.run(() => supabase.rpc("reopen_closed_case", { p_case: c.id }), null, "Suivi administratif rouvert").catch(() => undefined)}>Rouvrir le suivi</button>}
      </section>
    );
  return (
    <section className="dos-note"><Archive size={20} />
      <div><b>Véhicule rendu, dossier à clôturer</b><p>{clear ? "Tout est facturé et réglé." : "Il reste une facture ou une somme à régulariser : le dossier reste visible dans le suivi administratif."}{!isBilling(w.role) ? " Le service administratif s’en charge." : ""}</p></div>
      <CloseButton caseId={c.id} clear={clear} />
    </section>
  );
}

/** Client perdu ou devis sans suite : le dossier sort des listes actives, rien n’est supprimé. */
export function NoFollowUp({ c }: { c: Case }) {
  const w = useWorkshop();
  const name = useNames();
  const close = useClosing();
  const [asking, setAsking] = useState(false);
  if (DEMO_BUILD || c.returned_at || isReceived(c)) return null;
  if (c.closed_at)
    return (
      <section className="dos-note"><Archive size={20} />
        <div><b>Dossier classé sans suite</b><p>Le {new Date(c.closed_at).toLocaleDateString("fr-FR")}{c.closed_by ? ` par ${name(c.closed_by)}` : ""} · {c.closing_note}</p></div>
        {isBilling(w.role) && <button type="button" className="text-button" disabled={w.busy} onClick={() => void w.run(() => supabase.rpc("reopen_closed_case", { p_case: c.id }), null, "Dossier rouvert").catch(() => undefined)}>Rouvrir le dossier</button>}
      </section>
    );
  if (!isBilling(w.role) || quoteAccepted(c)) return null;
  return (
    <p>
      <button type="button" className="text-button" onClick={() => setAsking(true)}><Archive size={14} /> Classer le dossier sans suite</button>
      {asking && <ReasonDialog title="Classer sans suite" description="Le véhicule n’a pas été réceptionné. Le dossier et ses devis restent consultables, et le dossier peut être rouvert." label="Motif" confirm="Classer sans suite" min={5} suggestions={["Devis refusé par le client", "Client sans réponse", "Réparé ailleurs"]} busy={w.busy} onConfirm={(reason) => close(c.id, reason)} close={() => setAsking(false)} />}
    </p>
  );
}
