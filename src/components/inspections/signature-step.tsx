import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, PenLine } from "lucide-react";
import { toast } from "sonner";
import { signInspection } from "@/lib/inspection.functions";
import {
  BUCKET,
  compactPath,
  consentTexts,
  kindLabels,
  problems,
  reference,
  rightsNotice,
  staffConsent,
  warnings,
} from "@/lib/inspections";
import { supabase } from "@/lib/supabase";
import { PdfPreviewButton } from "@/components/pdf-preview";
import { useWorkshop } from "@/components/workshop-provider";
import { SignaturePad } from "./signature-pad";
import { InspectionSummary } from "./summary";
import { errorText, type Draft, type InspectionBundle } from "./use-inspection";

type Signer = { name: string; quality: string; consent: boolean; image: string | null };

function SignerBox({
  title,
  value,
  onChange,
  quality,
  text,
}: {
  title: string;
  value: Signer;
  onChange: (s: Signer) => void;
  quality?: boolean;
  text: string;
}) {
  const set = (patch: Partial<Signer>) => onChange({ ...value, ...patch });
  return (
    <section className="edl-signer" aria-label={title}>
      <h3>{title}</h3>
      <label className="form-field">
        <span>Nom et prénom</span>
        <input value={value.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
      </label>
      {quality && (
        <label className="form-field">
          <span>Qualité, si ce n’est pas le client</span>
          <input
            value={value.quality}
            maxLength={120}
            placeholder="Ex. conjoint, salarié"
            onChange={(e) => set({ quality: e.target.value })}
          />
        </label>
      )}
      <label className="edl-consent">
        <input
          type="checkbox"
          checked={value.consent}
          onChange={(e) => set({ consent: e.target.checked })}
        />
        <span>« {text} »</span>
      </label>
      <SignaturePad label={`Signature : ${title}`} onChange={(image) => set({ image })} />
    </section>
  );
}

export function SignatureStep({
  bundle,
  draft,
  blocker,
  goTo,
}: {
  bundle: InspectionBundle;
  draft: Draft;
  blocker: string | null;
  goTo: (step: string) => void;
}) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const sign = useServerFn(signInspection);
  const { inspection, context, photos, reception } = bundle;
  const out = inspection.kind === "restitution";
  const me = w.data.people.find((p) => p.id === w.user?.id)?.display_name ?? "";
  const [client, setClient] = useState<Signer>({
    name: context.client_name,
    quality: "",
    consent: false,
    image: null,
  });
  // L’équipe peut se charger après l’affichage : le nom proposé suit tant qu’il n’a pas été modifié.
  const [staffInput, setStaff] = useState<Omit<Signer, "name"> & { name: string | null }>({
    name: null,
    quality: "",
    consent: false,
    image: null,
  });
  const staff: Signer = {
    ...staffInput,
    name: staffInput.name ?? (me === "Collaborateur" ? "" : me),
  };
  const [withoutClient, setWithoutClient] = useState(false);
  const [busy, setBusy] = useState(false);
  const blocking = problems(inspection.kind, draft.data, reception?.data);
  const notes = warnings(inspection.kind, draft.data, photos);
  const missing = (who: string, s: Signer) => [
    ...(s.name.trim().length > 1 ? [] : [`nom du ${who}`]),
    ...(s.consent ? [] : [`mention à cocher par le ${who}`]),
    ...(s.image ? [] : [`signature du ${who}`]),
  ];
  const left = [
    ...(withoutClient ? [] : missing("client", client)),
    ...missing("réceptionnaire", staff),
  ];
  const ready = !blocking.length && !blocker && !left.length;

  async function submit() {
    setBusy(true);
    try {
      if (!(await draft.flush()))
        throw new Error("Le brouillon n’a pas pu être enregistré. Vérifiez la connexion.");
      const as = (s: Signer) => ({
        name: s.name.trim(),
        quality: s.quality.trim(),
        consent: true as const,
        image: s.image!,
      });
      const result = await sign({
        data: {
          id: inspection.id,
          revision: draft.revision.current,
          photos: photos.map((p) => p.id),
          client: withoutClient ? null : as(client),
          staff: as(staff),
        },
      });
      if (result.pdf)
        toast.success(`État des lieux de ${kindLabels[inspection.kind]} signé et archivé`);
      else
        toast.warning(
          "Fiche signée. Le PDF n’a pas pu être préparé : relancez-le depuis la fiche.",
        );
      w.refresh();
      void qc.invalidateQueries({ queryKey: ["inspections"] });
      await qc.invalidateQueries({ queryKey: ["inspection", inspection.id] });
    } catch (e) {
      toast.error(errorText(e, "La signature n’a pas pu être enregistrée"));
      setBusy(false);
    }
  }

  return (
    <>
      <section className="section-card">
        <div className="edl-row between">
          <h2>Récapitulatif avant signature</h2>
          <PdfPreviewButton
            label="Aperçu du PDF"
            build={async () => {
              const { createInspectionPdf } = await import("@/lib/inspection-pdf");
              const bytes = new Map(
                await Promise.all(
                  photos.map(async (p) => {
                    const { data } = await supabase.storage
                      .from(BUCKET)
                      .download(compactPath(p.path));
                    return [p.id, data ? new Uint8Array(await data.arrayBuffer()) : null] as const;
                  }),
                ),
              );
              const pdf = await createInspectionPdf({
                inspection: { ...inspection, data: draft.data },
                context,
                reception,
                photos,
                signatures: [],
                image: (p) => bytes.get(p.id) ?? null,
              });
              return {
                blob: pdf.output("blob") as Blob,
                name: `${reference(inspection.kind, context.case_number, inspection.version)}-projet.pdf`,
              };
            }}
          />
        </div>
        <InspectionSummary bundle={bundle} data={draft.data} />
      </section>
      {out && (
        <section className="section-card">
          <h2>Décision du client</h2>
          <div className="edl-choice" role="radiogroup" aria-label="Décision du client">
            {(
              [
                ["sans_reserve", "Restitution sans réserve"],
                ["avec_reserve", "Restitution avec réserve"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={draft.data.decision === v}
                className={
                  draft.data.decision === v ? `on ${v === "sans_reserve" ? "good" : "warn"}` : ""
                }
                onClick={() => draft.change({ decision: v })}
              >
                {l}
              </button>
            ))}
          </div>
          {draft.data.decision === "avec_reserve" && (
            <label className="form-field">
              <span>
                Description de la réserve <b>*</b>
              </span>
              <textarea
                rows={4}
                maxLength={3000}
                required
                value={draft.data.reserve}
                onChange={(e) => draft.change({ reserve: e.target.value })}
              />
            </label>
          )}
        </section>
      )}
      <section className="section-card">
        <h2>Signatures</h2>
        {[...blocking, ...(blocker ? [{ step: "controle", message: blocker }] : [])].map((p) => (
          <button
            type="button"
            key={p.message}
            className="edl-problem"
            onClick={() => goTo(p.step)}
          >
            <AlertTriangle size={18} /> {p.message}
          </button>
        ))}
        {notes.map((p) => (
          <button
            type="button"
            key={p.message}
            className="edl-problem soft"
            onClick={() => goTo(p.step)}
          >
            <AlertTriangle size={18} /> {p.message} (non bloquant)
          </button>
        ))}
        {out && <p className="edl-help">{rightsNotice}</p>}
        {inspection.version > 1 && (
          <label className="edl-consent">
            <input
              type="checkbox"
              checked={withoutClient}
              onChange={(e) => setWithoutClient(e.target.checked)}
            />
            <span>
              Enregistrer cette correction sans nouvelle signature du client. Le document
              l’indiquera clairement.
            </span>
          </label>
        )}
        <div className="edl-signers">
          {!withoutClient && (
            <SignerBox
              title="Client"
              value={client}
              onChange={setClient}
              quality
              text={consentTexts[inspection.kind]}
            />
          )}
          <SignerBox
            title="Réceptionnaire"
            value={staff}
            onChange={(next) =>
              setStaff({ ...next, name: next.name === staff.name ? staffInput.name : next.name })
            }
            text={staffConsent}
          />
        </div>
        {!!left.length && <p className="edl-help edl-left">Il reste : {left.join(", ")}.</p>}
        <button
          type="button"
          className="button primary edl-big"
          disabled={!ready || busy}
          onClick={() => void submit()}
        >
          <PenLine size={20} />{" "}
          {busy
            ? "Signature et archivage…"
            : out
              ? "Signer et restituer le véhicule"
              : "Signer l’état des lieux"}
        </button>
      </section>
    </>
  );
}
