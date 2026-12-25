import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudOff,
  LoaderCircle,
  Minus,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { isAdmin } from "@/lib/roles";
import { supabase } from "@/lib/supabase";
import {
  accessories as commonAccessories,
  BUCKET,
  buildChecks,
  caseLabel,
  compactPath,
  damageTypes,
  fromLocalInput,
  fuelLabel,
  guidedSlots,
  kilometres,
  kindLabels,
  levelLabel,
  numbered,
  outcomeLabels,
  photoSlots,
  prestations,
  resultLabels,
  scopeLabels,
  scopesFor,
  toLocalInput,
  type CheckResult,
  type Outcome,
  type Prestation,
} from "@/lib/inspections";
import { ReturnOverride } from "@/components/pilotage/case-followup";
import { caseStatus } from "@/lib/workshop";
import {
  bodyLabels,
  bodyTypes,
  silhouette,
  toneColors,
  viewLabels,
  type BodyType,
} from "@/lib/vehicle-silhouettes";
import { Plate } from "@/components/workshop-shared";
import { useWorkshop } from "@/components/workshop-provider";
import { DamageEditor } from "./damages";
import { PhotoButtons, PhotoSlots, Thumb } from "./photos";
import { SignatureStep } from "./signature-step";
import { TaskList } from "./summary";
import {
  errorText,
  useChecklist,
  useDraft,
  usePhotoActions,
  usePhotoUrls,
  type Draft,
  type InspectionBundle,
} from "./use-inspection";

const steps = {
  reception: [
    ["infos", "Informations"],
    ["dommages", "Schéma et dommages"],
    ["photos", "Photos"],
    ["signature", "Signature"],
  ],
  restitution: [
    ["infos", "Informations"],
    ["photos", "Photos"],
    ["comparaison", "Avant / après"],
    ["controle", "Contrôle qualité"],
    ["signature", "Signature"],
  ],
} as const;

export function InspectionEditor({
  bundle,
  close,
}: {
  bundle: InspectionBundle;
  close: () => void;
}) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const { inspection, context, photos, reception } = bundle;
  const draft = useDraft(inspection);
  const actions = usePhotoActions(inspection);
  const url = usePhotoUrls(photos);
  const list = steps[inspection.kind];
  const [step, setStep] = useState<string>("infos");
  const index = Math.max(
    0,
    list.findIndex(([k]) => k === step),
  );
  const go = (next: string) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };
  const out = inspection.kind === "restitution";
  const vehicle = w.data.cases.find((c) => c.id === inspection.case_id);
  const status = vehicle ? caseStatus(vehicle, w.data.tasks) : "";
  // Mêmes conditions que le bouton « Enregistrer la restitution » du dossier.
  const blocker =
    !out || vehicle?.returned_at || vehicle?.return_override_at
      ? null
      : status !== "Prêt à restituer"
        ? "Toutes les interventions du dossier doivent être terminées"
        : !vehicle?.quality_checked_at
          ? "Le contrôle qualité du dossier doit être validé par le responsable"
          : null;

  async function discard() {
    if (
      !window.confirm(
        "Abandonner ce brouillon ? Les informations et photos saisies seront supprimées.",
      )
    )
      return;
    try {
      await draft.flush();
      const own = photos
        .filter((p) => p.path.split("/")[1] === inspection.id)
        .flatMap((p) => [p.path, compactPath(p.path)]);
      if (own.length) await supabase.storage.from(BUCKET).remove(own);
      const { error } = await supabase.rpc("discard_inspection", { p_id: inspection.id });
      if (error) throw new Error(error.message);
      await qc.invalidateQueries({ queryKey: ["inspections"] });
      close();
    } catch (e) {
      toast.error(errorText(e, "Le brouillon n’a pas pu être supprimé"));
    }
  }

  return (
    <div className="edl">
      <header className="edl-head">
        <button
          type="button"
          className="button secondary"
          onClick={() => void draft.flush().then(close)}
        >
          <ArrowLeft size={18} /> Liste
        </button>
        <div>
          <h1>
            État des lieux de {kindLabels[inspection.kind]}
            {inspection.version > 1 && ` · version ${inspection.version}`}
          </h1>
          <p>
            <Plate value={context.plate} /> {context.brand} {context.model} · {context.client_name}{" "}
            · <span className="nowrap">Dossier {caseLabel(context.case_number)}</span>
          </p>
        </div>
        <SaveBadge draft={draft} />
      </header>
      {inspection.version > 1 && (
        <div className="alert-box">
          Correction : {inspection.correction_reason}. La version {inspection.version - 1} reste en
          vigueur jusqu’à la signature.
        </div>
      )}
      {draft.state === "conflict" && (
        <div className="alert-box">
          Cette fiche a été modifiée ou signée sur un autre appareil.
          <button className="button secondary" onClick={() => window.location.reload()}>
            Recharger la fiche
          </button>
        </div>
      )}
      {out && vehicle && (status !== "Prêt à restituer" || vehicle.return_override_at) && (
        <ReturnOverride c={vehicle} />
      )}
      <nav className="edl-steps" aria-label="Étapes de la fiche">
        {list.map(([key, label], i) => (
          <button
            key={key}
            type="button"
            className={i === index ? "active" : ""}
            aria-current={i === index ? "step" : undefined}
            onClick={() => go(key)}
          >
            <span>{i + 1}</span> {label}
          </button>
        ))}
      </nav>

      {step === "infos" && <Infos bundle={bundle} draft={draft} />}
      {step === "dommages" && (
        <section className="section-card">
          <h2>Schéma du véhicule</h2>
          <BodyPicker value={draft.data.body} onChange={(body) => draft.change({ body })} />
          <DamageEditor
            draft={draft}
            body={draft.data.body}
            photos={photos}
            url={url}
            actions={actions}
          />
        </section>
      )}
      {step === "photos" && (
        <section className="section-card">
          <h2>Photographies {out ? "à la restitution" : "à la réception"}</h2>
          <p className="edl-help">
            Chaque photo est horodatée et conservée dans le dossier du véhicule.
          </p>
          <PhotoSlots photos={photos} url={url} actions={actions} />
        </section>
      )}
      {step === "comparaison" && reception && (
        <Comparison bundle={bundle} draft={draft} actions={actions} />
      )}
      {step === "controle" && <Quality bundle={bundle} draft={draft} blocker={blocker} />}
      {step === "signature" && (
        <SignatureStep bundle={bundle} draft={draft} blocker={blocker} goTo={go} />
      )}

      <footer className="edl-foot">
        <button
          type="button"
          aria-label="Abandonner le brouillon"
          className="button secondary edl-danger"
          onClick={() => void discard()}
        >
          <Trash2 size={18} /> Abandonner
        </button>
        <span />
        {index > 0 && (
          <button
            type="button"
            className="button secondary"
            onClick={() => go(list[index - 1]![0])}
          >
            <ArrowLeft size={18} /> Précédent
          </button>
        )}
        {index < list.length - 1 && (
          <button type="button" className="button primary" onClick={() => go(list[index + 1]![0])}>
            Suivant <ArrowRight size={18} />
          </button>
        )}
      </footer>
    </div>
  );
}

function SaveBadge({ draft }: { draft: Draft }) {
  if (draft.state === "saved")
    return (
      <span className="edl-save ok" role="status">
        <Check size={16} /> Brouillon enregistré
      </span>
    );
  if (draft.state === "saving")
    return (
      <span className="edl-save" role="status">
        <LoaderCircle className="edl-spin" size={16} /> Enregistrement…
      </span>
    );
  return (
    <span className="edl-save ko" role="status">
      <CloudOff size={16} />{" "}
      {draft.state === "conflict" ? "Fiche à recharger" : "Non enregistré, nouvel essai en cours"}
    </span>
  );
}

function BodyPicker({ value, onChange }: { value: BodyType; onChange: (b: BodyType) => void }) {
  return (
    <div className="edl-bodies" role="radiogroup" aria-label="Silhouette du véhicule">
      {bodyTypes.map((b) => (
        <button
          key={b}
          type="button"
          role="radio"
          aria-checked={value === b}
          className={value === b ? "on" : ""}
          onClick={() => onChange(b)}
        >
          <svg viewBox="0 0 400 170" aria-hidden="true">
            {silhouette(b, "gauche").map((s, i) => (
              <path
                key={i}
                d={s.d}
                fill={s.tone === "none" ? "none" : `rgb(${toneColors[s.tone].join(" ")})`}
                stroke={s.stroke ? "#3b4653" : "none"}
                strokeWidth={s.stroke && s.stroke * 1.6}
              />
            ))}
          </svg>
          {bodyLabels[b]}
        </button>
      ))}
    </div>
  );
}

const whole = (v: string) =>
  v.trim() === ""
    ? null
    : Math.min(9_999_999, Math.max(0, Math.round(Number(v.replace(/\D/g, "")))));

function Infos({ bundle, draft }: { bundle: InspectionBundle; draft: Draft }) {
  const { inspection, context, reception } = bundle;
  const { data: d, change } = draft;
  const out = inspection.kind === "restitution";
  const [extra, setExtra] = useState("");
  const before = reception?.data.mileage ?? null;
  const km = d.mileage !== null && before !== null ? d.mileage - before : null;
  const toggle = (a: string) =>
    change((x) => ({
      accessories: x.accessories.includes(a)
        ? x.accessories.filter((v) => v !== a)
        : [...x.accessories, a],
    }));
  const addExtra = () => {
    const v = extra.trim();
    if (v && !d.accessories.includes(v)) toggle(v);
    setExtra("");
  };
  return (
    <>
      <section className="section-card">
        <h2>Client et véhicule</h2>
        <dl className="edl-facts">
          {[
            ["Client", context.client_name],
            ["Téléphone", context.phone],
            ["E-mail", context.email],
            ["Adresse", context.address],
            ["Immatriculation", context.plate],
            ["Marque et modèle", `${context.brand} ${context.model}`],
            ["Dossier", caseLabel(context.case_number)],
            ["Devis", context.quote_reference],
          ].map(([l, v]) => (
            <div key={l}>
              <dt>{l}</dt>
              <dd>{v || "Non renseigné"}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="section-card">
        <h2>{out ? "Restitution" : "Arrivée"}</h2>
        <div className="form-grid">
          <label className="form-field">
            <span>Date et heure {out ? "de restitution" : "d’arrivée"}</span>
            <input
              type="datetime-local"
              value={toLocalInput(d.at)}
              onChange={(e) => change({ at: fromLocalInput(e.target.value) })}
            />
          </label>
          <label className="form-field">
            <span>Kilométrage {out ? "de sortie" : ""}</span>
            <input
              inputMode="numeric"
              value={d.mileage ?? ""}
              placeholder="Ex. 54200"
              onChange={(e) => change({ mileage: whole(e.target.value) })}
            />
          </label>
        </div>
        {out && (
          <p className={`edl-diff ${km !== null && km < 0 ? "ko" : ""}`}>
            Entrée : <b>{kilometres(before)}</b> · Différence :{" "}
            <b>{km === null ? "—" : `${km > 0 ? "+ " : ""}${kilometres(km)}`}</b>
            {km !== null && km < 0 && " · inférieur au kilométrage d’entrée, vérifiez la saisie"}
          </p>
        )}
        <div className="edl-level">
          <div className="edl-choice small" role="radiogroup" aria-label="Énergie">
            {(["carburant", "batterie"] as const).map((e) => (
              <button
                key={e}
                type="button"
                role="radio"
                aria-checked={d.energy === e}
                className={d.energy === e ? "on" : ""}
                onClick={() => change({ energy: e, level: null })}
              >
                {e === "carburant" ? "Carburant" : "Batterie"}
              </button>
            ))}
          </div>
          {d.energy === "carburant" ? (
            <div className="edl-gauge" role="radiogroup" aria-label="Niveau de carburant">
              {Array.from({ length: 9 }, (_, i) => i * 12.5).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={d.level === v}
                  className={d.level !== null && v <= d.level ? "fill" : ""}
                  onClick={() => change({ level: v })}
                >
                  {fuelLabel(v)}
                </button>
              ))}
            </div>
          ) : (
            <label className="form-field edl-battery">
              <span>Niveau de batterie (%)</span>
              <input
                inputMode="numeric"
                value={d.level ?? ""}
                onChange={(e) =>
                  change({
                    level:
                      e.target.value.trim() === ""
                        ? null
                        : Math.min(100, whole(e.target.value) ?? 0),
                  })
                }
              />
            </label>
          )}
          {out && reception && (
            <p className="edl-help">À l’entrée : {levelLabel(reception.data)}</p>
          )}
        </div>
      </section>
      {out ? (
        <section className="section-card">
          <h2>Travaux réalisés</h2>
          <p className="edl-help">
            Repris du dossier atelier et figés dans la fiche à la signature.
          </p>
          <TaskList tasks={context.tasks} />
        </section>
      ) : (
        <section className="section-card">
          <h2>Intervention et contenu du véhicule</h2>
          <label className="form-field">
            <span>Motif de l’intervention</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={d.reason}
              onChange={(e) => change({ reason: e.target.value })}
            />
          </label>
          <div className="form-field">
            <span>Nombre de clés remises</span>
            <div className="edl-counter">
              <button
                type="button"
                aria-label="Une clé de moins"
                onClick={() => change({ keys: Math.max(0, (d.keys ?? 1) - 1) })}
              >
                <Minus size={20} />
              </button>
              <output aria-label="Nombre de clés">{d.keys ?? "—"}</output>
              <button
                type="button"
                aria-label="Une clé de plus"
                onClick={() => change({ keys: Math.min(20, (d.keys ?? 0) + 1) })}
              >
                <Plus size={20} />
              </button>
            </div>
          </div>
          <div className="form-field">
            <span>Accessoires présents</span>
            <div className="edl-chips">
              {[...new Set([...commonAccessories, ...d.accessories])].map((a) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={d.accessories.includes(a)}
                  className={d.accessories.includes(a) ? "on" : ""}
                  onClick={() => toggle(a)}
                >
                  {d.accessories.includes(a) && <Check size={16} />} {a}
                </button>
              ))}
            </div>
            <div className="edl-row">
              <input
                aria-label="Autre accessoire"
                placeholder="Autre accessoire"
                maxLength={120}
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addExtra())}
              />
              <button type="button" className="button secondary" onClick={addExtra}>
                Ajouter
              </button>
            </div>
          </div>
          <label className="form-field">
            <span>Objets laissés dans le véhicule</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={d.belongings}
              onChange={(e) => change({ belongings: e.target.value })}
            />
          </label>
        </section>
      )}
      <section className="section-card">
        <h2>Observations {out ? "et éventuelles réserves" : "complémentaires"}</h2>
        <label className="form-field">
          <span>Observations</span>
          <textarea
            rows={3}
            maxLength={4000}
            value={d.notes}
            onChange={(e) => change({ notes: e.target.value })}
          />
        </label>
        {out && (
          <p className="edl-help">Les réserves du client se saisissent à l’étape Signature.</p>
        )}
      </section>
    </>
  );
}

function Comparison({
  bundle,
  draft,
  actions,
}: {
  bundle: InspectionBundle;
  draft: Draft;
  actions: ReturnType<typeof usePhotoActions>;
}) {
  const { photos, receptionPhotos } = bundle;
  const reception = bundle.reception!;
  const urlIn = usePhotoUrls(receptionPhotos);
  const urlOut = usePhotoUrls(photos);
  const { data: d, change } = draft;
  const initial = numbered(reception.data.damages);
  const outcome = (id: string, patch: { status?: Outcome; note?: string }) =>
    change((x) => ({
      outcomes: {
        ...x.outcomes,
        [id]: { status: x.outcomes[id]?.status ?? "", note: x.outcomes[id]?.note ?? "", ...patch },
      },
    }));
  return (
    <>
      <section className="section-card">
        <h2>Photos avant / après</h2>
        {guidedSlots.map((slot) => {
          const [a, b] = [
            receptionPhotos.filter((p) => p.slot === slot),
            photos.filter((p) => p.slot === slot),
          ];
          return (
            <div className="edl-compare" key={slot} data-compare={slot}>
              <h3>{photoSlots[slot]}</h3>
              <div>
                <b>Entrée</b>
                {a.map((p) => (
                  <Thumb key={p.id} photo={p} url={urlIn} label={`${photoSlots[slot]}, entrée`} />
                ))}
                {!a.length && <p className="empty-small">Pas de photo à l’entrée</p>}
              </div>
              <div>
                <b>Sortie</b>
                {b.map((p) => (
                  <Thumb
                    key={p.id}
                    photo={p}
                    url={urlOut}
                    label={`${photoSlots[slot]}, sortie`}
                    onRemove={() => actions.remove([p])}
                  />
                ))}
                {!b.length && (
                  <PhotoButtons actions={actions} slot={slot} label={photoSlots[slot]} />
                )}
              </div>
            </div>
          );
        })}
      </section>
      <section className="section-card">
        <h2>Dommages constatés à la réception</h2>
        {!initial.length && <p>Aucun dommage n’avait été signalé à la réception.</p>}
        <ul className="edl-damages">
          {initial.map(({ damage, number }) => {
            const o = d.outcomes[damage.id];
            return (
              <li key={damage.id}>
                <span className="edl-number">{number}</span>
                <div className="edl-damage-fields">
                  <p>
                    <b>{damageTypes[damage.type]}</b> · {viewLabels[damage.view]}
                    {damage.note && ` · ${damage.note}`}
                  </p>
                  <div className="edl-thumbs">
                    {receptionPhotos
                      .filter((p) => p.damage_id === damage.id)
                      .map((p) => (
                        <Thumb
                          key={p.id}
                          photo={p}
                          url={urlIn}
                          label={`Dommage n° ${number}, entrée`}
                        />
                      ))}
                    {photos
                      .filter((p) => p.damage_id === damage.id)
                      .map((p) => (
                        <Thumb
                          key={p.id}
                          photo={p}
                          url={urlOut}
                          label={`Dommage n° ${number}, sortie`}
                          onRemove={() => actions.remove([p])}
                        />
                      ))}
                  </div>
                  <div
                    className="edl-choice"
                    role="radiogroup"
                    aria-label={`État du dommage n° ${number}`}
                  >
                    {(Object.entries(outcomeLabels) as [Outcome, string][]).map(([v, l]) => (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={o?.status === v}
                        className={
                          o?.status === v
                            ? `on ${v === "repare" ? "good" : v === "non_concerne" ? "" : "warn"}`
                            : ""
                        }
                        onClick={() => outcome(damage.id, { status: v })}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  <div className="edl-row">
                    <input
                      aria-label={`Remarque sur le dommage n° ${number}`}
                      placeholder="Remarque (facultatif)"
                      maxLength={500}
                      value={o?.note ?? ""}
                      onChange={(e) => outcome(damage.id, { note: e.target.value })}
                    />
                    <PhotoButtons
                      actions={actions}
                      slot="dommage"
                      damageId={damage.id}
                      label={`Dommage n° ${number}, sortie`}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="section-card">
        <h2>Nouveaux dommages</h2>
        <p className="edl-help">
          Repères rouges : réception (non modifiables). Repères orange : constatés aujourd’hui.
        </p>
        <DamageEditor
          draft={draft}
          body={reception.data.body}
          before={initial}
          photos={photos}
          url={urlOut}
          actions={actions}
        />
      </section>
    </>
  );
}

function Quality({
  bundle,
  draft,
  blocker,
}: {
  bundle: InspectionBundle;
  draft: Draft;
  blocker: string | null;
}) {
  const w = useWorkshop();
  const items = useChecklist();
  const { data: d, change } = draft;
  const suggested = scopesFor(bundle.context.tasks);
  const vehicle = w.data.cases.find((c) => c.id === bundle.inspection.case_id);
  // Première ouverture : prestations déduites des interventions. Ensuite, la liste suit la checklist en vigueur.
  useEffect(() => {
    if (!items.data) return;
    const scopes = d.checks.length ? d.scopes : suggested;
    const next = buildChecks(items.data, scopes, d.checks);
    if (JSON.stringify([next, scopes]) !== JSON.stringify([d.checks, d.scopes]))
      change({ checks: next, scopes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.data]);
  if (items.isError)
    return (
      <div className="alert-box">
        La checklist n’a pas pu être chargée.{" "}
        <button className="button secondary" onClick={() => void items.refetch()}>
          Réessayer
        </button>
      </div>
    );
  if (!items.data) return <p className="empty-small">Chargement de la checklist…</p>;
  const setCheck = (id: string, patch: { result?: CheckResult; note?: string }) =>
    change((x) => ({ checks: x.checks.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const toggle = (p: Prestation) =>
    change((x) => {
      const scopes = prestations.filter((v) =>
        v === p ? !x.scopes.includes(v) : x.scopes.includes(v),
      );
      return { scopes, checks: buildChecks(items.data, scopes, x.checks) };
    });
  const done = d.checks.filter((c) => c.result).length;
  return (
    <section className="section-card">
      <div className="edl-row between">
        <h2>Contrôle qualité avant restitution</h2>
        <span className={`badge ${done === d.checks.length && done ? "success" : "neutral"}`}>
          {done} / {d.checks.length}
        </span>
      </div>
      <div className="form-field">
        <span>Prestations concernées</span>
        <div className="edl-chips">
          {prestations.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={d.scopes.includes(p)}
              className={d.scopes.includes(p) ? "on" : ""}
              onClick={() => toggle(p)}
            >
              {d.scopes.includes(p) && <Check size={16} />} {scopeLabels[p]}
            </button>
          ))}
        </div>
      </div>
      <ul className="edl-checks">
        {d.checks.map((c) => (
          <li key={c.id} data-result={c.result}>
            <div>
              <b>{c.label}</b>
              {c.scope !== "toutes" && (
                <span className="badge neutral">{scopeLabels[c.scope]}</span>
              )}
            </div>
            <div className="edl-choice" role="radiogroup" aria-label={c.label}>
              {(Object.entries(resultLabels) as [CheckResult, string][]).map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={c.result === v}
                  className={
                    c.result === v
                      ? `on ${v === "conforme" ? "good" : v === "non_conforme" ? "warn" : ""}`
                      : ""
                  }
                  onClick={() => setCheck(c.id, { result: v })}
                >
                  {l}
                </button>
              ))}
            </div>
            {c.result === "non_conforme" && (
              <input
                aria-label={`Précision : ${c.label}`}
                placeholder="Précisez (obligatoire)"
                maxLength={500}
                value={c.note}
                onChange={(e) => setCheck(c.id, { note: e.target.value })}
              />
            )}
          </li>
        ))}
      </ul>
      {blocker ? (
        <div className="alert-box">
          <ShieldCheck size={22} />
          <div>
            <b>{blocker}</b>
            <p>La restitution reste bloquée jusque-là, comme dans le dossier atelier.</p>
          </div>
          {vehicle &&
            caseStatus(vehicle, w.data.tasks) === "Prêt à restituer" &&
            isAdmin(w.role) && (
              <button
                type="button"
                className="button primary"
                disabled={w.busy || done < d.checks.length}
                title={done < d.checks.length ? "Complétez d’abord la checklist" : undefined}
                onClick={() =>
                  w
                    .action("quality", vehicle.id, {
                      notes: "Contrôle fait sur la fiche de restitution",
                    })
                    .catch(() => {})
                }
              >
                Valider le contrôle qualité
              </button>
            )}
        </div>
      ) : (
        <div className="ready-box">
          <ShieldCheck size={22} /> <b>{vehicle?.quality_checked_at ? "Contrôle qualité du dossier validé" : "Restitution autorisée par dérogation"}</b>
        </div>
      )}
    </section>
  );
}
