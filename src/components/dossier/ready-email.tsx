import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import { isOffice } from "@/lib/roles";
import { previewReadyEmail, sendReadyEmail } from "@/lib/ready-email.functions";
import { useWorkshop } from "@/components/workshop-provider";

type ReadyPreview = {
  caseId: string;
  recipient: string;
  subject: string;
  text: string;
  returned: boolean;
  status: string;
};
export function ReadyEmailControl({ caseId, returned }: { caseId: string; returned: boolean }) {
  const w = useWorkshop();
  const c = w.data.cases.find((item) => item.id === caseId)!;
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ReadyPreview | null>(null);
  const getPreview = useServerFn(previewReadyEmail);
  const sendEmail = useServerFn(sendReadyEmail);
  const status = c.ready_email_status;
  const statusLabel =
    status === "Envoyé"
      ? "E-mail envoyé"
      : status || "Aucun envoi enregistré";
  async function openPreview() {
    setBusy(true);
    try {
      setPreview(await getPreview({ data: { caseId } }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "La prévisualisation est indisponible");
    } finally {
      setBusy(false);
    }
  }
  async function confirmSend() {
    setBusy(true);
    try {
      const result = await sendEmail({ data: { caseId } });
      if (result.emailStatus === "sent") toast.success(result.message);
      else toast.warning(result.message ?? "Aucun nouvel e-mail envoyé");
      setPreview(null);
      w.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "L’envoi a échoué");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ready-box">
      <Mail size={20} />
      <div>
        <b>E-mail client · {statusLabel}</b>
        {status === "Envoyé" && (
          <p className="success-text">
            E-mail envoyé{c.ready_email_sent_at ? ` le ${new Date(c.ready_email_sent_at).toLocaleString("fr-FR")}` : ""}
            {c.ready_email_recipient ? ` pour ${c.ready_email_recipient}` : ""}.
          </p>
        )}
        {status === "Adresse manquante" && <p className="warning-text">Adresse manquante : corrigez la fiche client avant de réessayer.</p>}
        {status === "Échec" && <p className="warning-text">Échec confirmé : {c.ready_email_error || "Le service d’envoi a refusé l’envoi"}.</p>}
        {status === "Résultat à vérifier" && <p className="warning-text">Résultat à vérifier : aucune relance tant que l’envoi précédent n’est pas confirmé.</p>}
        {status === "En cours" && <p>Envoi en cours ; les doubles clics et relances simultanées sont bloqués.</p>}
        {!status && <p>Le client n’a pas encore été prévenu. L’accueil peut envoyer l’e-mail d’ici.</p>}
        {c.ready_email_error && !["Échec", "Résultat à vérifier"].includes(status) && <p>{c.ready_email_error}</p>}
      </div>
      {isOffice(w.role) && status !== "Envoyé" && status !== "En cours" && (
        <button className="button secondary small" disabled={busy} onClick={status === "Résultat à vérifier" ? confirmSend : openPreview}>
          {busy ? "Veuillez patienter…" : status === "Résultat à vérifier" ? "Vérifier l’envoi précédent" : status === "Échec" || status === "Adresse manquante" ? "Réessayer l’envoi" : returned ? "Prévisualiser l’e-mail de restitution" : "Prévisualiser l’e-mail"}
        </button>
      )}
      {preview && (
        <div className="task-edit ready-email-preview">
          <h3>Confirmation avant envoi</h3>
          <p><b>Destinataire :</b> {preview.recipient || "Adresse manquante"}</p>
          <p><b>Objet :</b> {preview.subject}</p>
          <pre className="email-preview-text">{preview.text}</pre>
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setPreview(null)}>Annuler</button>
            <button className="button primary" disabled={busy || !preview.recipient || preview.status === "Envoyé"} onClick={confirmSend}>
              {busy ? "Envoi en cours…" : "Confirmer l’envoi unique"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

