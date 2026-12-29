import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, FileText, PenLine, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DEMO_BUILD } from "@/lib/demo";
import { supabase } from "@/lib/supabase";
import { documentBlob } from "@/lib/quote-pdf";
import { quoteValidUntil, totals, type CompanyInfo, type Quote } from "@/lib/quotes";
import { signatureActive, signatureFilters, signatureLabel, signatureWaiting, type SignatureFilter, type SignatureRequest } from "@/lib/signature";
import { cancelQuoteSignature, refreshQuoteSignature, remindQuoteSignature, sendQuoteForSignature, signatureSetup } from "@/lib/signature.functions";
import { PdfPreviewButton } from "./pdf-preview";
import { ReasonDialog } from "./pilotage/reason-dialog";
import { useQuotes } from "./quotes-provider";
import { useWorkshop } from "./workshop-provider";

const at = (s: string | null) => (s ? new Date(s).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "");
const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/** La signature en ligne est-elle activée sur ce serveur ? Absente de la démonstration. */
export function useSignatureSetup() {
  const w = useWorkshop(), s = useQuotes();
  const run = useServerFn(signatureSetup);
  return useQuery({ queryKey: ["signature", "setup", w.user?.id], enabled: !DEMO_BUILD && !!w.user && s.allowed, staleTime: 300_000, queryFn: () => run() }).data;
}

/** Compteurs de la page Devis ; un clic filtre la liste. */
export function SignatureFilters({ value, change }: { value: string | undefined; change: (v: SignatureFilter | undefined) => void }) {
  const w = useWorkshop();
  const setup = useSignatureSetup();
  const counts = useQuery({
    queryKey: ["quotes", "signature-counts", w.user?.id],
    enabled: !!setup?.enabled,
    refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      const r = await supabase.rpc("signature_counts").abortSignal(signal);
      if (r.error) throw r.error;
      return r.data as Record<SignatureFilter, number>;
    },
  }).data;
  if (!setup?.enabled) return null;
  return (
    <div className="pil-chips" role="group" aria-label="Signature des devis">
      {signatureFilters.map((f) => (
        <button key={f.key} type="button" aria-pressed={value === f.key} className={value === f.key ? "on" : ""} onClick={() => change(value === f.key ? undefined : f.key)}>
          {f.label} <b>{counts?.[f.key] ?? "–"}</b>
        </button>
      ))}
    </div>
  );
}

type History = { requests: SignatureRequest[]; events: { id: number; title: string; created_at: string }[] };
/** Signature en ligne d’un devis : envoi confirmé, suivi, relance manuelle, annulation et pièces archivées. */
export function SignaturePanel({ q, sendable, issuer }: { q: Quote; sendable: boolean; issuer: CompanyInfo }) {
  const w = useWorkshop(), s = useQuotes(), qc = useQueryClient();
  const setup = useSignatureSetup();
  const [dialog, setDialog] = useState<"send" | "cancel" | null>(null);
  const [send, remind, cancel, refresh] = [useServerFn(sendQuoteForSignature), useServerFn(remindQuoteSignature), useServerFn(cancelQuoteSignature), useServerFn(refreshQuoteSignature)];
  const history = useQuery<History>({
    queryKey: ["quotes", "signature", w.user?.id, q.id],
    enabled: !DEMO_BUILD && !!w.user && s.allowed,
    refetchInterval: (query) => (query.state.data?.requests[0] && signatureActive(query.state.data.requests[0].status) ? 20_000 : false),
    queryFn: async ({ signal }) => {
      const r = await supabase.from("signature_requests").select("*").eq("quote_id", q.id).order("created_at", { ascending: false }).abortSignal(signal);
      if (r.error) throw r.error;
      const ids = r.data.map((x) => x.id);
      const e = ids.length ? await supabase.from("signature_events").select("id,request_id,title,created_at").in("request_id", ids).order("id", { ascending: false }).limit(100).abortSignal(signal) : null;
      if (e?.error) throw e.error;
      return { requests: r.data, events: e?.data ?? [] };
    },
  });
  const action = useMutation({
    mutationFn: async (run: () => Promise<{ ok: boolean; message: string }>) => {
      const result = await run();
      await Promise.all([qc.invalidateQueries({ queryKey: ["quotes"] }), qc.invalidateQueries({ queryKey: ["atelier"] })]);
      return result;
    },
    onSuccess: (r) => r.message && (r.ok ? toast.success(r.message) : toast.warning(r.message)),
    onError: () => toast.error("L’action n’a pas abouti. Vérifiez l’état affiché avant de recommencer."),
  });
  const requests = history.data?.requests ?? [];
  const last = requests[0];
  if (DEMO_BUILD || (!setup?.enabled && !last)) return null;
  const active = !!last && signatureActive(last.status);
  const busy = action.isPending;
  const late = !!last && signatureWaiting(last.status) && !!last.expires_at && new Date(last.expires_at) <= new Date();
  const open = async (bucket: string, path: string) => {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 60);
    if (error || !data?.signedUrl) toast.error("Le document est inaccessible");
    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const files = (r: SignatureRequest) => ([["PDF original", r.original_path], ["PDF signé", r.signed_path], ["Certificat de signature", r.certificate_path], ["Journal de preuve", r.audit_path]] as const).filter((f): f is typeof f & readonly [string, string] => !!f[1]);
  return (
    <div className="quote-review" data-testid="signature-panel">
      <div className="quote-review-head">
        <b>Signature en ligne</b>
        {last && <span className={`quote-status ${last.status === "accepte" ? "s-Accepté" : ["refuse", "expire", "erreur", "a_verifier"].includes(last.status) ? "s-Refusé" : ""}`}>{late ? "Lien expiré" : signatureLabel(last.status)}</span>}
      </div>
      {last ? (
        <>
          <p className="form-hint">
            Version {last.quote_version} · {euros(last.amount)} TTC · {last.signer_name} ({last.signer_email})
            {last.sent_at && ` · envoyé le ${at(last.sent_at)}`}
            {last.opened_at && ` · consulté le ${at(last.opened_at)}`}
            {last.signed_at && ` · signé le ${at(last.signed_at)}`}
            {last.accepted_at && ` · accepté le ${at(last.accepted_at)}`}
            {signatureWaiting(last.status) && last.expires_at && ` · lien valable jusqu’au ${at(last.expires_at)}`}
            {last.reminded_at && ` · relancé le ${at(last.reminded_at)}`}
          </p>
          {last.refusal_reason && <p className="form-hint">Motif du refus : {last.refusal_reason}</p>}
          {last.error && <p className="warning-text">{last.error}</p>}
          {active && last.status !== "preparation" && <p className="form-hint">Le véhicule ne peut pas être réceptionné tant que la signature n’est pas vérifiée et archivée.</p>}
          {last.envelope_id && <p className="form-hint">Document {last.envelope_id}{last.synced_at && ` · dernier contrôle le ${at(last.synced_at)}`}</p>}
        </>
      ) : (
        <p className="form-hint">Le client reçoit un lien personnel pour consulter, télécharger, signer ou refuser ce devis. Sa signature vérifiée vaut accord ; la réception du véhicule reste une action de l’accueil.</p>
      )}
      <div className="quote-actions">
        {s.canWrite && setup?.enabled && sendable && !active && (
          <button className="button primary small" disabled={busy || history.isLoading || s.missingCompanyFields.length > 0} onClick={() => (q.customer_email ? setDialog("send") : toast.error("Ajoutez l’adresse e-mail du client dans le devis"))}>
            <PenLine size={14} /> Envoyer pour signature
          </button>
        )}
        {s.canWrite && setup?.enabled && last && signatureWaiting(last.status) && !late && (
          <button className="button secondary small" disabled={busy} onClick={() => window.confirm(`Renvoyer le lien de signature à ${last.signer_email} ?`) && action.mutate(() => remind({ data: { id: last.id } }))}>
            <Bell size={14} /> Relancer le client
          </button>
        )}
        {s.canWrite && last && (signatureWaiting(last.status) || last.status === "preparation") && (
          <button className="button secondary small" disabled={busy} onClick={() => setDialog("cancel")}><X size={14} /> Annuler la demande</button>
        )}
        {setup?.enabled && last?.envelope_id && (active || last.status === "annulation" || last.status === "expire") && (
          <button className="button secondary small" disabled={busy} onClick={() => action.mutate(() => refresh({ data: { quoteId: q.id } }))}><RefreshCw size={14} /> Consulter l’état</button>
        )}
      </div>
      {requests.map((r) => files(r).length > 0 && (
        <div className="quote-actions" key={r.id}>
          {requests.length > 1 && <span className="table-subtext">Demande du {at(r.created_at)}</span>}
          {files(r).map(([label, path]) => <button key={path} className="text-button" onClick={() => void open("archives", path)}><FileText size={13} /> {label}</button>)}
        </div>
      ))}
      {!!history.data?.events.length && (
        <details>
          <summary>Historique</summary>
          <ul className="form-hint">{history.data.events.map((e) => <li key={e.id}>{at(e.created_at)} · {e.title}</li>)}</ul>
        </details>
      )}
      {history.isError && <p className="warning-text">L’état de la signature est momentanément inaccessible.</p>}
      {dialog === "send" && <ConfirmSend q={q} issuer={issuer} emailCode={!!setup?.emailCode} busy={busy} close={() => setDialog(null)} confirm={(input) => action.mutate(() => send({ data: input }), { onSettled: () => setDialog(null) })} />}
      {dialog === "cancel" && last && (
        <ReasonDialog title="Annuler la demande de signature" description="Le lien envoyé au client ne permettra plus de signer. Le devis lui-même n’est pas annulé." label="Motif" confirm="Annuler la demande" suggestions={["Erreur dans le devis", "Demande du client", "Accord reçu autrement"]} busy={busy}
          onConfirm={(reason) => action.mutateAsync(() => cancel({ data: { id: last.id, reason } })).then((r) => r.ok, () => false)} close={() => setDialog(null)} />
      )}
    </div>
  );
}

function ConfirmSend({ q, issuer, emailCode, busy, close, confirm }: { q: Quote; issuer: CompanyInfo; emailCode: boolean; busy: boolean; close: () => void; confirm: (input: { quoteId: string; email: string; amount: number }) => void }) {
  const [checked, setChecked] = useState(false);
  const ttc = Math.round(totals(q.lines, q.vat_rate).ttc * 100) / 100;
  const rows: [string, string][] = [
    ["Devis", `${q.number} · version ${q.version ?? 1}`],
    ["Client", q.customer_name],
    ["Adresse e-mail", q.customer_email],
    ["Véhicule", q.vehicle],
    ["Montant TTC", euros(ttc)],
    ["Valable jusqu’au", quoteValidUntil(q).toLocaleDateString("fr-FR")],
    ["Mode de signature", emailCode ? "Signature en ligne simple, avec code reçu par e-mail" : "Signature en ligne simple, par lien personnel reçu par e-mail"],
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="quote-dialog">
        <DialogTitle>Envoyer pour signature</DialogTitle>
        <DialogDescription>Vérifiez les informations : le contenu du devis sera figé dès l’envoi.</DialogDescription>
        <table className="quote-lines"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td><b>{v}</b></td></tr>)}</tbody></table>
        <div className="quote-actions">
          <PdfPreviewButton label="Aperçu du PDF à signer" build={() => documentBlob({ ...q, type: "Devis", date: q.created_at, accepted: null, onSignatureSlot: () => undefined }, issuer)} />
        </div>
        <label className="quote-review-check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> J’ai vérifié le devis, le montant et l’adresse e-mail du client.</label>
        <div className="quote-actions">
          <button className="button secondary" disabled={busy} onClick={close}>Retour</button>
          <button className="button primary" disabled={busy || !checked} onClick={() => confirm({ quoteId: q.id, email: q.customer_email, amount: ttc })}><PenLine size={14} /> {busy ? "Envoi en cours…" : "Envoyer au client"}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
