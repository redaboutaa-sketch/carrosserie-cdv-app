import { useState, useEffect, type ReactNode, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import logo from "@/assets/logo-carrosserie-vendeville.png.asset.json";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  X,
  Plus,
  FileText,
  Upload,
  Check,
  Phone,
  Calendar,
  User,
  FlaskConical,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Paperclip,
  Mail,
  PackagePlus,
  FileSearch,
} from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { previewReadyEmail, sendReadyEmail } from "@/lib/ready-email.functions";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { useWorkshop } from "./workshop-provider";
import { Plate, StatusBadge, Category, Progress, dateLabel } from "./workshop-shared";
import { caseStatus, smsStatusLabel, taskCategories, taskStatuses, type Task } from "@/lib/workshop";
import { PlanForm, planSummary } from "./plan-form";
import { acceptMethods } from "@/lib/quotes";
import { ExpertiseReports } from "./expertise-reports";
export function Modal({
  title,
  description,
  children,
  close,
  wide = false,
  header,
}: {
  title: string;
  description: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  header?: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className={`workshop-modal ${wide ? "wide" : ""} ${header ? "has-logo" : ""}`}>
        {header}
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Field({
  label,
  name,
  required = false,
  type = "text",
  value,
}: {
  label: string;
  name: string;
  required?: boolean;
  type?: string;
  value?: string;
}) {
  return (
    <label className="form-field">
      <span>
        {label}
        {required && <b> *</b>}
      </span>
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={value}
        maxLength={type === "tel" ? 30 : 200}
        min={type === "number" ? 0 : undefined}
      />
    </label>
  );
}
function payload(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(
    Array.from(new FormData(e.currentTarget).entries()).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}
export function NewVehicle() {
  const w = useWorkshop();
  return (
    <Modal
      title="Enregistrer un véhicule"
      description="Une nouvelle entrée crée un dossier distinct pour ce véhicule."
      close={() => w.setNewOpen(false)}
    >
      <form
        onSubmit={async (e) => {
          const p = payload(e);
          try {
            await w.action("create", null, p);
            w.setNewOpen(false);
          } catch {
            // erreur déjà signalée par le fournisseur
          }
        }}
      >
        <div className="form-section-title">Le véhicule</div>
        <div className="form-grid">
          <Field label="Immatriculation" name="plate" required />
          <Field
            label="Date d’entrée"
            name="entry_date"
            type="date"
            value={new Date().toISOString().slice(0, 10)}
            required
          />
          <Field label="Marque" name="brand" required />
          <Field label="Modèle" name="model" required />
          <Field label="Kilométrage" name="mileage" type="number" value="0" />
        </div>
        <div className="form-section-title">Le client</div>
        <div className="form-grid">
          <Field label="Nom et prénom" name="client_name" required />
          <Field label="Téléphone" name="phone" type="tel" />
        </div>
        <label className="form-field">
          <span>Motif de la visite</span>
          <textarea name="reason" maxLength={2000} rows={2} />
        </label>
        <label className="form-field">
          <span>Notes internes</span>
          <textarea name="notes" maxLength={5000} rows={2} />
        </label>
        <p className="form-hint">
          <Paperclip size={14} /> Vous pourrez ajouter les photos à la réception dans le dossier
          créé.
        </p>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={() => w.setNewOpen(false)}>
            Annuler
          </button>
          <button className="button primary" disabled={w.busy}>
            Créer le dossier <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}
function TaskCard({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const w = useWorkshop();
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [planning, setPlanning] = useState(false);
  const office = w.demo || w.role === "accueil" || w.role === "responsable";
  return (
    <div className="task-card">
      <div className="task-title-row">
        <span className={`task-check ${task.status === "Terminée" ? "done" : ""}`}>
          <Check size={14} />
        </span>
        <div>
          <b>{task.title}</b>
          <p>{task.description}</p>
        </div>
        <StatusBadge status={task.status} />
      </div>
      <div className="task-meta">
        <Category name={task.category} />
        <span>
          <User size={13} />
          {w.data.people.find((p) => p.id === task.assignee_id)?.display_name ?? "Non assignée"}
        </span>
        {task.part && task.status === "En attente de pièces" && (
          <span className="warning-text">
            {task.part}
            {task.delivery_date ? ` · livraison ${dateLabel(task.delivery_date)}` : ""}
          </span>
        )}
        {canEdit && (
          <button className="text-button" onClick={() => setEditing(!editing)}>
            {editing ? "Fermer" : "Mettre à jour"}
          </button>
        )}
        {canEdit && office && (
          <button className="text-button" onClick={() => setAssigning(!assigning)}>
            Modifier l’affectation
          </button>
        )}
        {canEdit && office && (
          <button className="text-button" onClick={() => setPlanning(!planning)}>
            <Calendar size={13} /> {planning ? "Fermer le planning" : task.planned_start ? "Modifier le rendez-vous" : "Planifier"}
          </button>
        )}
        {canEdit && (
          <Link className="text-button" to="/pieces" search={{ tab: "demandes", task: task.id, new: 1 }} onClick={() => w.openCase(null)}>
            <PackagePlus size={13} /> Demander une pièce
          </Link>
        )}
      </div>
      <p className="task-notes">{planSummary(task)}</p>
      {planning && (
        <div className="task-edit">
          <PlanForm task={task} onDone={() => setPlanning(false)} />
        </div>
      )}
      {assigning && (
        <form
          className="task-edit"
          onSubmit={async (e) => {
            const p = payload(e);
            try {
              await w.action("task_edit", task.id, p);
              setAssigning(false);
            } catch {
              // erreur déjà signalée par le fournisseur
            }
          }}
        >
          <label className="form-field">
            <span>Technicien assigné</span>
            <select name="assignee_id" defaultValue={task.assignee_id ?? ""}>
              <option value="">Non assignée</option>
              {w.data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Description de l’intervention</span>
            <textarea name="description" defaultValue={task.description} maxLength={2000} />
          </label>
          <button className="button primary small" disabled={w.busy}>
            Enregistrer l’affectation
          </button>
        </form>
      )}
      {task.notes && <p className="task-notes">{task.notes}</p>}
      {editing && (
        <form
          className="task-edit"
          onSubmit={async (e) => {
            const p = payload(e);
            try {
              await w.action("task_status", task.id, p);
              setEditing(false);
            } catch {
              // erreur déjà signalée par le fournisseur
            }
          }}
        >
          <label className="form-field">
            <span>Statut de l’intervention</span>
            <select name="status" defaultValue={task.status}>
              {taskStatuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <Field label="Pièce attendue" name="part" value={task.part} />
            <Field
              label="Date de livraison prévue"
              name="delivery_date"
              type="date"
              value={task.delivery_date ?? ""}
            />
          </div>
          <label className="form-field">
            <span>Notes internes de l’intervention</span>
            <textarea name="notes" defaultValue={task.notes} maxLength={3000} />
          </label>
          <button disabled={w.busy} className="button primary small">
            Enregistrer la mise à jour
          </button>
        </form>
      )}
    </div>
  );
}
type ReadyPreview = {
  caseId: string;
  recipient: string;
  subject: string;
  text: string;
  returned: boolean;
  status: string;
};
function ReadyEmailControl({ caseId, returned }: { caseId: string; returned: boolean }) {
  const w = useWorkshop();
  const c = w.data.cases.find((item) => item.id === caseId)!;
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ReadyPreview | null>(null);
  const getPreview = useServerFn(previewReadyEmail);
  const sendEmail = useServerFn(sendReadyEmail);
  const status = c.ready_email_status;
  const statusLabel =
    status === "Envoyé"
      ? "Accepté par Brevo"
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
            Accepté par Brevo{c.ready_email_sent_at ? ` le ${new Date(c.ready_email_sent_at).toLocaleString("fr-FR")}` : ""}
            {c.ready_email_recipient ? ` pour ${c.ready_email_recipient}` : ""}.
          </p>
        )}
        {status === "Adresse manquante" && <p className="warning-text">Adresse manquante : corrigez la fiche client avant de réessayer.</p>}
        {status === "Échec" && <p className="warning-text">Échec confirmé : {c.ready_email_error || "Brevo a refusé l’envoi"}.</p>}
        {status === "Résultat à vérifier" && <p className="warning-text">Résultat à vérifier : aucune relance tant que l’envoi précédent n’est pas confirmé.</p>}
        {status === "En cours" && <p>Envoi en cours ; les doubles clics et relances simultanées sont bloqués.</p>}
        {!status && <p>Le véhicule est prêt. Vérifiez le destinataire et le contenu avant l’envoi.</p>}
        {c.ready_email_error && !["Échec", "Résultat à vérifier"].includes(status) && <p>{c.ready_email_error}</p>}
      </div>
      {status !== "Envoyé" && status !== "En cours" && (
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

export function VehicleDetail({ id }: { id: string }) {
  const w = useWorkshop();
  const c = w.data.cases.find((c) => c.id === id);
  const [tab, setTab] = useState("Interventions"),
    [add, setAdd] = useState(false);
  const [editReception, setEditReception] = useState(false);
  if (!c)
    return (
      <Modal
        title="Dossier véhicule"
        description={
          w.loading
            ? "Chargement du dossier…"
            : "Ce dossier n’est pas accessible. Fermez cette fenêtre puis réessayez."
        }
        close={() => w.openCase(null)}
      >
        <p>{w.loading ? "Chargement…" : "Dossier indisponible"}</p>
      </Modal>
    );
  const ts = w.data.tasks.filter((t) => t.case_id === id);
  const status = caseStatus(c, w.data.tasks);
  const office = w.demo || w.role === "accueil" || w.role === "responsable";
  const previous = w.data.cases.filter(
    (v) =>
      v.plate.replace(/[^a-z0-9]/gi, "").toLowerCase() ===
        c.plate.replace(/[^a-z0-9]/gi, "").toLowerCase() && v.id !== id,
  );
  return (
    <Modal
      wide
      title={`${c.brand} ${c.model}`}
      description={`Dossier véhicule · Entrée le ${dateLabel(c.entry_date)}`}
      close={() => w.openCase(null)}
    >
      <div className="detail-summary">
        <Plate value={c.plate} />
        <StatusBadge status={status} />
        <span className="muted">{c.mileage.toLocaleString("fr-FR")} km</span>
      </div>
      <div className="client-summary">
        <div>
          <User size={16} />
          <b>{c.client_name}</b>
        </div>
        <span>
          <Phone size={15} />
          {c.phone || "Numéro non renseigné"}
        </span>
        <span>
          <Calendar size={15} />
          {dateLabel(c.entry_date)}
        </span>
      </div>
      <p className="detail-reason">{c.reason}</p>
      {c.notes && <p className="internal-note">Note interne · {c.notes}</p>}
      {(w.demo || w.role === "responsable") && !c.returned_at && (
        <Link className="button primary small generate-quote" to="/devis" search={{ new: c.id }} onClick={() => w.openCase(null)}>
          <FileText size={14} /> Générer un devis
        </Link>
      )}
      {(w.demo || w.role === "responsable") && !c.returned_at && (
        <Link className="button secondary small generate-quote" to="/devis" search={{ new: c.id, assistant: "expertise" }} onClick={() => w.openCase(null)}>
          <FileSearch size={14} /> Importer une expertise
        </Link>
      )}
      {(w.demo || w.role === "responsable") && (
        <Link className="button secondary small generate-quote" to="/devis" search={{ tab: "factures", invoice: c.id }} onClick={() => w.openCase(null)}>
          <FileText size={14} /> Générer une facture
        </Link>
      )}
      {office && !c.returned_at && (
        <button className="text-button" onClick={() => setEditReception(!editReception)}>
          Modifier les coordonnées et notes
        </button>
      )}
      {editReception && (
        <form
          className="task-edit"
          onSubmit={async (e) => {
            const p = payload(e);
            try {
              await w.action("case_edit", id, p);
              setEditReception(false);
            } catch {
              // erreur déjà signalée par le fournisseur
            }
          }}
        >
          <div className="form-grid">
            <Field
              label="Nom et prénom du client"
              name="client_name"
              required
              value={c.client_name}
            />
            <Field label="Téléphone du client" name="phone" type="tel" value={c.phone} />
          </div>
          <label className="form-field">
            <span>Motif de la visite</span>
            <textarea name="reason" defaultValue={c.reason} maxLength={2000} />
          </label>
          <label className="form-field">
            <span>Notes de réception</span>
            <textarea name="notes" defaultValue={c.notes} maxLength={5000} />
          </label>
          <button className="button primary small" disabled={w.busy}>
            Enregistrer les coordonnées
          </button>
        </form>
      )}
      {previous.length > 0 && (
        <div className="internal-note">
          {previous.length} précédent(s) dossier(s) :{" "}
          {previous.map((v) => (
            <button key={v.id} className="text-button" onClick={() => w.openCase(v.id)}>
              {dateLabel(v.entry_date)}
            </button>
          ))}
        </div>
      )}
      <div className="detail-tabs" role="tablist">
        {["Interventions", "Devis", ...(office ? ["Expertises"] : []), "Documents", "Historique", "SMS"].map((t) => (
          <button
            role="tab"
            aria-selected={tab === t}
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t}
            {t === "Interventions" && <span>{ts.length}</span>}
          </button>
        ))}
      </div>
      <div className="detail-body">
        {tab === "Interventions" && (
          <>
            <div className="section-row">
              <h3>Suivi des interventions</h3>
              <Progress vehicle={c} tasks={w.data.tasks} />
            </div>
            {!c.quote_validated_at && (
              <div className="alert-box">
                <FileText size={18} />
                <div>
                  <b>En attente de validation du devis</b>
                  <p>Validez le devis avant d’activer les interventions.</p>
                </div>
                {office && (
                  <button className="text-button" onClick={() => setTab("Devis")}>
                    Valider le devis lié <ArrowRight size={14} />
                  </button>
                )}
              </div>
            )}
            {ts.map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                canEdit={!c.returned_at && (office || t.assignee_id === w.user?.id)}
              />
            ))}
            {ts.length === 0 && c.quote_validated_at && (
              <div className="empty-small">
                Aucune intervention. Ajoutez les travaux prévus au devis.
              </div>
            )}
            {office && c.quote_validated_at && !c.returned_at && (
              <button className="button secondary dashed" onClick={() => setAdd(!add)}>
                <Plus size={16} /> Ajouter une intervention
              </button>
            )}
            {add && (
              <form
                className="task-edit"
                onSubmit={async (e) => {
                  const p = payload(e);
                  try {
                    await w.action("task_add", id, p);
                    setAdd(false);
                  } catch {
                    // erreur déjà signalée par le fournisseur
                  }
                }}
              >
                <Field label="Intitulé de l’intervention" name="title" required />
                <label className="form-field">
                  <span>Description précise</span>
                  <textarea name="description" maxLength={2000} />
                </label>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Catégorie</span>
                    <select name="category">
                      {taskCategories.map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Technicien assigné</span>
                    <select name="assignee_id">
                      <option value="">Non assignée</option>
                      {w.data.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.display_name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button className="button primary" disabled={w.busy}>
                  Ajouter l’intervention
                </button>
              </form>
            )}
            {!w.demo && office && ts.length > 0 && (status === "Prêt à restituer" || status === "Restitué") && (
              <ReadyEmailControl caseId={id} returned={status === "Restitué"} />
            )}
            {(status === "Prêt à restituer" || status === "Restitué") && (
              <QualityControl caseId={id} />
            )}
            {status === "Prêt à restituer" && office && (
              <div className="ready-box">
                <Check size={20} />
                <div>
                  <b>Le véhicule est prêt à être récupéré</b>
                  <p>
                    {c.quality_checked_at
                      ? "Toutes les interventions sont terminées et le contrôle qualité est validé."
                      : "Toutes les interventions sont terminées. La restitution sera possible après le contrôle qualité du responsable."}
                  </p>
                </div>
                <button
                  className="button primary small"
                  disabled={!c.quality_checked_at || w.busy}
                  title={c.quality_checked_at ? undefined : "Le contrôle qualité doit d’abord être validé par le responsable"}
                  onClick={() => {
                    if (window.confirm("Confirmer la restitution du véhicule au client ?"))
                      w.action("return", id, {}).catch(() => {});
                  }}
                >
                  Enregistrer la restitution
                </button>
              </div>
            )}
          </>
        )}
        {tab === "Devis" && (
          <>
            {c.quote_validated_at ? (
              <div className="ready-box">
                <ShieldCheck size={24} />
                <div>
                  <b>Devis {c.quote_reference} validé</b>
                  <p>
                    {new Date(c.quote_validated_at).toLocaleString("fr-FR")} · {c.quote_method}
                  </p>
                  <p>
                    Enregistré par{" "}
                    {w.data.people.find((p) => p.id === c.quote_validated_by)?.display_name ??
                      (w.demo ? "Camille Durand" : "un collaborateur")}
                  </p>
                </div>
              </div>
            ) : office ? (
              <div>
                <a className="button secondary full" href="/devis">
                  <FileText size={16} /> Valider le devis lié dans la page Devis
                </a>
                <div className="form-section-title">Enregistrer un devis externe</div>
              <form
                onSubmit={async (e) => {
                  const p = payload(e);
                  try {
                    await w.action("quote", id, p);
                    setTab("Interventions");
                  } catch {
                    // erreur déjà signalée par le fournisseur
                  }
                }}
              >
                <div className="form-grid">
                  <Field label="Référence du devis" name="reference" required />
                  <label className="form-field">
                    <span>Mode de validation client</span>
                    <select name="method">
                      {acceptMethods.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="form-hint">
                  La date et le collaborateur sont enregistrés automatiquement. Joignez le devis PDF
                  ci-dessous.
                </p>
                <button className="button primary" disabled={w.busy}>
                  <Check size={16} /> Enregistrer un devis externe
                </button>
              </form>
              </div>
            ) : (
              <div className="alert-box">Le devis attend une validation par l’accueil.</div>
            )}
            <Documents caseId={id} pdfOnly canUpload={office} />
          </>
        )}
        {tab === "Expertises" && office && <ExpertiseReports key={id} caseId={id} />}
        {tab === "Documents" && <Documents caseId={id} canUpload={office} />}
        {tab === "Historique" && (
          <div className="timeline">
            <div className="timeline-item">
              <span className="timeline-dot" />
              <b>Véhicule enregistré à l’accueil</b>
              <span>{new Date(c.created_at).toLocaleString("fr-FR")}</span>
            </div>
            {w.data.events
              .filter((e) => e.case_id === id)
              .map((e) => (
                <div className="timeline-item" key={e.id}>
                  <span className="timeline-dot" />
                  <b>{e.title}</b>
                  <span>
                    {new Date(e.created_at).toLocaleString("fr-FR")}
                    {e.actor_id
                      ? ` · ${w.data.people.find((p) => p.id === e.actor_id)?.display_name ?? "Collaborateur"}`
                      : ""}
                  </span>
                </div>
              ))}
          </div>
        )}
        {tab === "SMS" && (
          <>
            <div className="alert-box">
              <FlaskConical size={20} />
              <div>
                <b>SMS simulé</b>
                <p>Aucun SMS réel n’est envoyé. Chaque SMS simulé est enregistré dans ce journal.</p>
              </div>
            </div>
            {w.data.sms
              .filter((s) => s.case_id === id)
              .map((s) => (
                <div className="sms-card" key={s.id}>
                  <div>
                    <b>{smsStatusLabel(s.status)}</b>
                    <span>
                      {new Date(s.created_at).toLocaleString("fr-FR")} ·{" "}
                      {s.automatic ? "Automatique" : "Relance manuelle"}
                    </span>
                  </div>
                  <p>{s.body}</p>
                  {s.status === "Numéro manquant" && (
                    <span className="warning-text">
                      <AlertTriangle size={14} /> Le numéro du client est manquant.
                    </span>
                  )}
                </div>
              ))}
            {w.data.sms.filter((s) => s.case_id === id).length === 0 && (
              <div className="empty-small">
                Aucun SMS. Le message sera enregistré après la dernière intervention terminée.
              </div>
            )}
            {office && ["Prêt à restituer", "Restitué"].includes(status) && (
              <button
                className="button secondary"
                onClick={() => {
                  if (window.confirm("Enregistrer une relance manuelle de SMS simulé ?"))
                    w.action("sms_retry", id, {}).catch(() => {});
                }}
              >
                Enregistrer une relance de SMS simulé
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
function Documents({
  caseId,
  pdfOnly = false,
  canUpload,
}: {
  caseId: string;
  pdfOnly?: boolean;
  canUpload: boolean;
}) {
  const w = useWorkshop();
  const [files, setFiles] = useState<{ name: string; url: string }[]>([]),
    [loading, setLoading] = useState(false);
  useEffect(() => {
    if (w.demo) return;
    let alive = true;
    supabase.storage
      .from("dossiers")
      .list(caseId)
      .then(async ({ data, error }) => {
        if (error) {
          toast.error("Les documents n’ont pas pu être chargés");
          return;
        }
        const list = await Promise.all(
          (data ?? [])
            .filter((f) => !pdfOnly || f.name.endsWith(".pdf"))
            .map(async (f) => {
              const { data } = await supabase.storage
                .from("dossiers")
                .createSignedUrl(`${caseId}/${f.name}`, 60);
              return { name: f.name, url: data?.signedUrl ?? "" };
            }),
        );
        if (alive) setFiles(list);
      });
    return () => {
      alive = false;
    };
  }, [caseId, w.demo, pdfOnly]);
  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Le fichier doit faire moins de 10 Mo");
      return;
    }
    if (
      !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      (pdfOnly && file.type !== "application/pdf")
    ) {
      toast.error("Choisissez un PDF ou une image JPG, PNG ou WebP");
      return;
    }
    setLoading(true);
    try {
      if (w.demo) {
        setFiles((f) => [...f, { name: file.name, url: URL.createObjectURL(file) }]);
        toast.success("Document ajouté à la démonstration (non conservé après actualisation)");
      } else {
        const name = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error } = await supabase.storage.from("dossiers").upload(`${caseId}/${name}`, file);
        if (error) throw error;
        const { data } = await supabase.storage
          .from("dossiers")
          .createSignedUrl(`${caseId}/${name}`, 60);
        setFiles((f) => [...f, { name, url: data?.signedUrl ?? "" }]);
        toast.success("Document ajouté au dossier");
      }
    } catch {
      toast.error("Le document n’a pas pu être ajouté");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="documents">
      <h3>{pdfOnly ? "Devis PDF" : "Photos de réception et documents"}</h3>
      {canUpload && (
        <label className="upload-zone">
          <Upload size={23} />
          <b>
            {loading
              ? "Ajout en cours…"
              : pdfOnly
                ? "Joindre le devis PDF"
                : "Ajouter des photos ou un document"}
          </b>
          <span>
            PDF, JPG, PNG, WebP · 10 Mo maximum{w.demo ? " · Démonstration temporaire" : ""}
          </span>
          <input
            type="file"
            aria-label={pdfOnly ? "Joindre le devis PDF" : "Ajouter des photos ou un document"}
            accept={pdfOnly ? "application/pdf" : "application/pdf,image/jpeg,image/png,image/webp"}
            disabled={loading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
            }}
          />
        </label>
      )}
      {files.map((f) => (
        <a className="file-row" key={f.url} href={f.url} target="_blank" rel="noreferrer">
          <FileText size={18} />
          {f.name}
          <ArrowRight size={15} />
        </a>
      ))}
    </div>
  );
}
export function LoginModal() {
  const w = useWorkshop();
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [signup, setSignup] = useState(false),
    [forgot, setForgot] = useState(false);
  async function social(provider: "google" | "lovable") {
    setError("");
    const r = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: window.location.origin,
    });
    if (r.error) setError("La connexion a échoué. Réessayez.");
    else if (!r.redirected) {
      w.setLoginOpen(false);
    }
  }
  return (
    <Modal
      title={
        forgot
          ? "Mot de passe oublié"
          : signup
            ? "Créer mon compte"
            : "Bienvenue dans votre atelier"
      }
      description="Accès réservé aux collaborateurs autorisés de la Carrosserie de Vendeville."
      close={() => w.setLoginOpen(false)}
      header={
        <div className="login-logo">
          <img
            src={logo.url}
            alt="Carrosserie de Vendeville — carrosserie, peinture, pare-brise"
            width={801}
            height={401}
          />
        </div>
      }
    >
      <form
        onSubmit={async (e) => {
          const p = payload(e);
          setPending(true);
          setError("");
          try {
            if (forgot) {
              const { error } = await supabase.auth.resetPasswordForEmail(p["email"] ?? "", {
                redirectTo: window.location.origin + "/reset-password",
              });
              if (error) throw error;
              toast.success("Si ce compte existe, un lien de réinitialisation lui sera envoyé.");
              w.setLoginOpen(false);
            } else if (signup) {
              const { error } = await supabase.auth.signUp({
                email: p["email"] ?? "",
                password: p["password"] ?? "",
                options: {
                  emailRedirectTo: window.location.origin,
                  data: { display_name: p["display_name"] ?? "" },
                },
              });
              if (error) throw error;
              toast.success(
                "Consultez votre e-mail pour confirmer votre compte. Le responsable devra ensuite autoriser votre accès.",
              );
              setSignup(false);
            } else {
              const { error } = await supabase.auth.signInWithPassword({
                email: p["email"] ?? "",
                password: p["password"] ?? "",
              });
              if (error) throw error;
              w.setLoginOpen(false);
            }
          } catch {
            setError(
              "Connexion impossible. Vérifiez vos informations et la confirmation de votre e-mail.",
            );
          } finally {
            setPending(false);
          }
        }}
      >
        {signup && <Field label="Nom du collaborateur" name="display_name" required />}
        <Field label="Adresse e-mail" name="email" type="email" required />
        {!forgot && (
          <label className="form-field">
            <span>Mot de passe</span>
            <input type="password" name="password" required minLength={8} maxLength={128} />
          </label>
        )}
        {error && <p className="warning-text">{error}</p>}
        <button className="button primary full" disabled={pending}>
          {pending
            ? "Veuillez patienter…"
            : forgot
              ? "Envoyer le lien"
              : signup
                ? "Créer mon compte"
                : "Se connecter"}
        </button>
      </form>
      {!forgot && (
        <>
          <div className="login-divider">ou continuer avec</div>
          <button className="button google-button full" onClick={() => social("google")}>
            <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            Continuer avec Google
          </button>
          <button className="button secondary full" onClick={() => social("lovable")}>
            <LovableMark className="size-4" /> Continuer avec Lovable
          </button>
        </>
      )}
      <div className="login-links">
        <button
          className="text-button"
          onClick={() => {
            setForgot(!forgot);
            setSignup(false);
          }}
        >
          {forgot ? "Retour à la connexion" : "Mot de passe oublié ?"}
        </button>
        {!forgot && (
          <button className="text-button" onClick={() => setSignup(!signup)}>
            {signup ? "J’ai déjà un compte" : "Créer un compte"}
          </button>
        )}
      </div>
      <p className="form-hint">
        <ShieldCheck size={15} /> La création d’un compte n’accorde aucun accès aux dossiers sans
        autorisation.
      </p>
    </Modal>
  );
}

/** Contrôle qualité : validé par le responsable uniquement, obligatoire avant la restitution. */
function QualityControl({ caseId }: { caseId: string }) {
  const w = useWorkshop();
  const [notes, setNotes] = useState("");
  const c = w.data.cases.find((x) => x.id === caseId);
  if (!c) return null;
  const canValidate = w.demo || w.role === "responsable";
  if (c.quality_checked_at)
    return (
      <div className="ready-box quality-box">
        <ShieldCheck size={20} />
        <div>
          <b>Contrôle qualité validé</b>
          <p>
            {new Date(c.quality_checked_at).toLocaleString("fr-FR")} ·{" "}
            {w.data.people.find((p) => p.id === c.quality_checked_by)?.display_name ?? "Responsable"}
            {c.quality_notes ? ` · ${c.quality_notes}` : ""}
          </p>
        </div>
      </div>
    );
  if (c.returned_at) return null;
  return (
    <div className="ready-box quality-box pending">
      <ShieldCheck size={20} />
      <div>
        <b>Contrôle qualité à valider</b>
        <p>
          {canValidate
            ? "Vérifiez le véhicule avant sa remise au client. La restitution reste bloquée jusqu’à votre validation."
            : "La restitution reste bloquée tant que le responsable n’a pas validé le contrôle qualité."}
        </p>
        {canValidate && (
          <textarea
            aria-label="Remarques du contrôle qualité"
            placeholder="Remarques (facultatif)"
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        )}
      </div>
      {canValidate && (
        <button
          className="button primary small"
          disabled={w.busy}
          onClick={() => w.action("quality", caseId, { notes }).catch(() => {})}
        >
          Valider le contrôle qualité
        </button>
      )}
    </div>
  );
}
