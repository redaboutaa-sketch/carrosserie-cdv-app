import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Download,
  FileWarning,
  Mail,
  PencilLine,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { archiveInspection, emailInspection, verifyInspection } from "@/lib/inspection.functions";
import { BUCKET, caseLabel, dateTime, kindLabels, reference } from "@/lib/inspections";
import { supabase } from "@/lib/supabase";
import { Plate } from "@/components/workshop-shared";
import { Modal } from "@/components/workshop-dialogs";
import { useWorkshop } from "@/components/workshop-provider";
import { InspectionSummary } from "./summary";
import { errorText, type InspectionBundle } from "./use-inspection";

const actionLabels: Record<string, string> = {
  creation: "Brouillon créé",
  signature: "Fiche signée",
  pdf: "PDF archivé",
  correction: "Correction ouverte",
  abandon: "Brouillon abandonné",
  email: "Envoi par e-mail",
};

export function SignedInspection({
  bundle,
  close,
  open,
}: {
  bundle: InspectionBundle;
  close: () => void;
  open: (id: string) => void;
}) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const { inspection, context, signatures, versions, events, emails } = bundle;
  const archive = useServerFn(archiveInspection);
  const verify = useServerFn(verifyInspection);
  const send = useServerFn(emailInspection);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<"" | "email" | "revise">("");
  const [email, setEmail] = useState(context.email);
  const [reason, setReason] = useState("");
  const name = `${reference(inspection.kind, context.case_number, inspection.version)}.pdf`;
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["inspection", inspection.id] }),
      qc.invalidateQueries({ queryKey: ["inspections"] }),
    ]);
  async function run(task: () => Promise<void>, fallback: string) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast.error(errorText(e, fallback));
    }
    setBusy(false);
  }
  const link = async (download: boolean) => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(inspection.pdf_path!, 300, download ? { download: name } : {});
    if (error) throw new Error("Le PDF n’a pas pu être ouvert");
    return data.signedUrl;
  };
  const download = () =>
    run(async () => {
      const a = document.createElement("a");
      a.href = await link(true);
      a.click();
    }, "Le téléchargement a échoué");
  const print = () => {
    // Tablettes et téléphones n’impriment pas un cadre intégré : le PDF s’ouvre dans un onglet, à imprimer depuis le navigateur.
    const tab = window.matchMedia("(pointer: coarse)").matches ? window.open("", "_blank") : null;
    void run(async () => {
      try {
        const href = await link(false);
        if (tab) {
          tab.location.href = href;
          return;
        }
        const blob = URL.createObjectURL(await (await fetch(href)).blob());
        const frame = document.createElement("iframe");
        frame.className = "edl-print";
        frame.src = blob;
        frame.onload = () => frame.contentWindow?.print();
        document.querySelectorAll(".edl-print").forEach((f) => f.remove());
        document.body.append(frame);
      } catch (e) {
        tab?.close();
        throw e;
      }
    }, "L’impression n’a pas pu être préparée");
  };

  return (
    <div className="edl">
      <header className="edl-head">
        <button type="button" className="button secondary" onClick={close}>
          <ArrowLeft size={18} /> Retour
        </button>
        <div>
          <h1>État des lieux de {kindLabels[inspection.kind]}</h1>
          <p>
            <Plate value={context.plate} /> {context.brand} {context.model} · {context.client_name}{" "}
            · <span className="nowrap">Dossier {caseLabel(context.case_number)}</span>
          </p>
        </div>
        <span className={`badge ${inspection.status === "signe" ? "success" : "neutral"}`}>
          {inspection.status === "signe" ? "Signé" : "Remplacé"} · version {inspection.version}
        </span>
      </header>
      {inspection.status === "remplace" && (
        <div className="alert-box">
          Cette version a été corrigée. Elle est conservée telle qu’elle a été signée.
        </div>
      )}
      <div className="edl-row edl-actions">
        {inspection.pdf_path ? (
          <>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download size={18} /> Télécharger
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={print}>
              <Printer size={18} /> Imprimer
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setModal("email")}
            >
              <Mail size={18} /> Envoyer par e-mail
            </button>
          </>
        ) : (
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await archive({ data: { id: inspection.id } });
                await refresh();
                toast.success("PDF archivé");
              }, "Le PDF n’a pas pu être préparé")
            }
          >
            <FileWarning size={18} /> {busy ? "Préparation…" : "Préparer le PDF signé"}
          </button>
        )}
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const r = await verify({ data: { id: inspection.id } });
              if (r.content && r.pdf !== false)
                toast.success(
                  r.pdf
                    ? "Intégrité vérifiée : contenu et PDF identiques à la signature"
                    : "Contenu intact. Le PDF n’est pas encore archivé.",
                );
              else
                toast.error("Attention : le document ne correspond plus à son empreinte d’origine");
            }, "La vérification a échoué")
          }
        >
          <ShieldCheck size={18} /> Vérifier l’intégrité
        </button>
        {inspection.status === "signe" && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => setModal("revise")}
          >
            <PencilLine size={18} /> Corriger
          </button>
        )}
      </div>
      <section className="section-card">
        <InspectionSummary bundle={bundle} data={inspection.data} />
        <div className="edl-signers">
          {signatures.map((s) => (
            <section className="edl-signer" key={s.party}>
              <h3>{s.party === "client" ? "Client" : "Réceptionnaire"}</h3>
              <p>
                <b>{s.name}</b>
                {s.quality && ` (${s.quality})`}
              </p>
              <img src={s.image} alt={`Signature de ${s.name}`} />
              <p className="edl-help">« {s.consent_text} »</p>
              <p className="edl-help">Signé le {dateTime(s.signed_at)}</p>
            </section>
          ))}
        </div>
      </section>
      <section className="section-card">
        <h2>Traçabilité</h2>
        <dl className="edl-facts wide">
          <div>
            <dt>Empreinte du contenu signé (SHA-256)</dt>
            <dd>{inspection.content_sha256}</dd>
          </div>
          <div>
            <dt>Empreinte du PDF (SHA-256)</dt>
            <dd>{inspection.pdf_sha256 ?? "PDF à préparer"}</dd>
          </div>
        </dl>
        {versions.length > 1 && (
          <div className="edl-row">
            {versions.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`button ${v.id === inspection.id ? "primary" : "secondary"}`}
                onClick={() => open(v.id)}
              >
                Version {v.version} ·{" "}
                {v.status === "brouillon"
                  ? "correction en cours"
                  : v.status === "signe"
                    ? "en vigueur"
                    : "remplacée"}
              </button>
            ))}
          </div>
        )}
        <ul className="edl-lines">
          {events.map((e) => (
            <li key={e.id}>
              <span>
                <b>{actionLabels[e.action] ?? e.action}</b> · version {e.version}
                {e.detail && ` · ${e.detail}`}
              </span>
              <span className="edl-help">
                {dateTime(e.created_at)} ·{" "}
                {w.data.people.find((p) => p.id === e.actor_id)?.display_name ?? "Collaborateur"}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {modal === "email" && (
        <Modal
          title="Envoyer par e-mail"
          description={`${name} sera joint au message.`}
          close={() => setModal("")}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const r = await send({ data: { id: inspection.id, email: email.trim() } });
                if (r.status === "sent") toast.success(r.message);
                else toast.warning(r.message);
                if (r.status === "sent") setModal("");
                await refresh();
              }, "L’envoi a échoué");
            }}
          >
            <label className="form-field">
              <span>Adresse du destinataire</span>
              <input
                type="email"
                required
                maxLength={200}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            {emails.map((m) => (
              <p key={m.id} className="edl-help">
                {dateTime(m.created_at)} · {m.recipient} · {m.status}
              </p>
            ))}
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={() => setModal("")}>
                Annuler
              </button>
              <button className="button primary" disabled={busy}>
                <Mail size={18} /> {busy ? "Envoi…" : "Envoyer"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "revise" && (
        <Modal
          title="Corriger cette fiche"
          description="Une nouvelle version sera créée. L’original signé est conservé et reste consultable."
          close={() => setModal("")}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { data, error } = await supabase.rpc("revise_inspection", {
                  p_id: inspection.id,
                  p_reason: reason,
                });
                if (error) throw new Error(error.message);
                await qc.invalidateQueries({ queryKey: ["inspections"] });
                setModal("");
                open(data);
              }, "La correction n’a pas pu être ouverte");
            }}
          >
            <label className="form-field">
              <span>Motif de la correction</span>
              <textarea
                required
                minLength={5}
                maxLength={1000}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={() => setModal("")}>
                Annuler
              </button>
              <button className="button primary" disabled={busy}>
                Créer la nouvelle version
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
