import { useState } from "react";
import { Modal } from "@/components/workshop-dialogs";

/** Motif obligatoire avant une action qui engage l’équipe (blocage, réouverture, dérogation). */
export function ReasonDialog({
  title,
  description,
  label,
  confirm,
  suggestions = [],
  parts = false,
  busy,
  min = 3,
  onConfirm,
  close,
}: {
  title: string;
  description: string;
  label: string;
  confirm: string;
  suggestions?: string[];
  parts?: boolean;
  busy: boolean;
  min?: number;
  onConfirm: (reason: string, parts: boolean) => Promise<boolean>;
  close: () => void;
}) {
  const [reason, setReason] = useState("");
  const [waitingPart, setWaitingPart] = useState(false);
  return (
    <Modal title={title} description={description} close={close}>
      <form
        className="pil-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onConfirm(reason.trim(), waitingPart)) close();
        }}
      >
        {suggestions.length > 0 && (
          <div className="pil-chips">
            {suggestions.map((s) => (
              <button type="button" key={s} className={reason === s ? "on" : ""} onClick={() => setReason(s)}>{s}</button>
            ))}
          </div>
        )}
        <label className="form-field">
          <span>{label} <b>*</b></span>
          <textarea required minLength={min} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {parts && (
          <label className="plan-check">
            <input type="checkbox" checked={waitingPart} onChange={(e) => setWaitingPart(e.target.checked)} /> J’attends une pièce
          </label>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={close}>Annuler</button>
          <button className="button primary" disabled={busy || reason.trim().length < min}>{confirm}</button>
        </div>
      </form>
    </Modal>
  );
}
