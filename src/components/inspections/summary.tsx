import {
  damageTypes,
  dateTime,
  kilometres,
  levelLabel,
  numbered,
  outcomeLabels,
  photoSlots,
  resultLabels,
  type InspectionData,
} from "@/lib/inspections";
import { bodyLabels, viewLabels } from "@/lib/vehicle-silhouettes";
import { Thumb } from "./photos";
import { usePhotoUrls, type InspectionBundle } from "./use-inspection";
import { VehicleDiagram } from "./vehicle-diagram";

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="edl-facts">
      {rows.map(([l, v]) => (
        <div key={l}>
          <dt>{l}</dt>
          <dd>{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Récapitulatif complet : relu avant signature, puis affiché tel quel pour une fiche signée. */
export function InspectionSummary({
  bundle,
  data,
}: {
  bundle: InspectionBundle;
  data: InspectionData;
}) {
  const { inspection, context, reception, photos } = bundle;
  const url = usePhotoUrls(photos);
  const out = inspection.kind === "restitution";
  const initial = numbered(out ? (reception?.data.damages ?? []) : data.damages);
  const added = out ? numbered(data.damages, initial.length) : [];
  const marks = [...initial, ...added.map((m) => ({ ...m, isNew: true }))];
  const body = out ? (reception?.data.body ?? data.body) : data.body;
  const km =
    out && data.mileage !== null && reception?.data.mileage != null
      ? data.mileage - reception.data.mileage
      : null;
  return (
    <div className="edl-summary">
      <h3>Client et véhicule</h3>
      <Facts
        rows={[
          ["Client", context.client_name],
          ["Téléphone", context.phone],
          ["E-mail", context.email],
          ["Immatriculation", context.plate],
          ["Véhicule", `${context.brand} ${context.model}`],
          ["Silhouette", bodyLabels[body]],
        ]}
      />
      <h3>{out ? "Restitution" : "Réception"}</h3>
      <Facts
        rows={
          out
            ? [
                ["Date et heure", dateTime(data.at)],
                ["Kilométrage d’entrée", kilometres(reception?.data.mileage ?? null)],
                ["Kilométrage de sortie", kilometres(data.mileage)],
                ["Différence", km === null ? "—" : `${km >= 0 ? "+ " : ""}${kilometres(km)}`],
                ["Niveau à l’entrée", reception ? levelLabel(reception.data) : "—"],
                ["Niveau à la sortie", levelLabel(data)],
              ]
            : [
                ["Date et heure d’arrivée", dateTime(data.at)],
                ["Kilométrage", kilometres(data.mileage)],
                ["Niveau", levelLabel(data)],
                ["Clés remises", data.keys === null ? "—" : String(data.keys)],
                ["Motif", data.reason],
                ["Accessoires", data.accessories.join(", ")],
                ["Objets laissés", data.belongings],
              ]
        }
      />
      {out && (
        <>
          <h3>Travaux réalisés</h3>
          <TaskList tasks={context.tasks} />
        </>
      )}
      <h3>État de la carrosserie</h3>
      <VehicleDiagram body={body} marks={marks} />
      {marks.length ? (
        <ul className="edl-lines">
          {marks.map((m) => {
            const o = out && !("isNew" in m) ? data.outcomes[m.damage.id] : undefined;
            return (
              <li key={m.damage.id}>
                <span className={`edl-number ${"isNew" in m ? "new" : ""}`}>{m.number}</span>
                <span>
                  <b>{damageTypes[m.damage.type]}</b> · {viewLabels[m.damage.view]}
                  {m.damage.note && ` · ${m.damage.note}`}
                </span>
                {"isNew" in m && <span className="badge warning">Nouveau dommage</span>}
                {o?.status && (
                  <span
                    className={`badge ${o.status === "repare" ? "success" : o.status === "non_concerne" ? "neutral" : "warning"}`}
                  >
                    {outcomeLabels[o.status]}
                    {o.note && ` · ${o.note}`}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>Aucun dommage apparent signalé.</p>
      )}
      {out && (
        <>
          {context.quality && <p className="edl-text"><b>Contrôle qualité conforme</b> le {dateTime(context.quality.at)}{context.quality.by ? ` par ${context.quality.by}` : ""}{context.quality.checks.length ? ` · ${context.quality.checks.filter((k) => k.result === "conforme").map((k) => k.label).join(", ")}` : ""}</p>}
          <h3>{context.quality ? "Vérifications à la restitution" : "Contrôle qualité"}</h3>
          <ul className="edl-lines">
            {data.checks.map((c) => (
              <li key={c.id}>
                <span>
                  {c.label}
                  {c.note && ` · ${c.note}`}
                </span>
                <span
                  className={`badge ${c.result === "conforme" ? "success" : c.result === "non_conforme" ? "warning" : "neutral"}`}
                >
                  {c.result ? resultLabels[c.result] : "À compléter"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Observations</h3>
      <p className="edl-text">{data.notes.trim() || "Aucune observation."}</p>
      {out && data.decision === "avec_reserve" && (
        <>
          <h3>Réserve du client</h3>
          <p className="edl-text">{data.reserve || "—"}</p>
        </>
      )}
      <h3>Photographies ({photos.length})</h3>
      <div className="edl-thumbs">
        {photos.map((p) => {
          const mark = marks.find((m) => m.damage.id === p.damage_id);
          const label = mark ? `Dommage n° ${mark.number}` : photoSlots[p.slot];
          return (
            <div key={p.id}>
              <Thumb photo={p} url={url} label={label} />
              <small>{label}</small>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TaskList({ tasks }: { tasks: InspectionBundle["context"]["tasks"] }) {
  if (!tasks.length) return <p>Aucune intervention enregistrée dans le dossier.</p>;
  return (
    <ul className="edl-lines">
      {tasks.map((t, i) => (
        <li key={i}>
          <span>
            <b>{t.title}</b> · {t.category}
            {t.description && ` · ${t.description}`}
          </span>
          <span className={`badge ${t.status === "Terminée" ? "success" : "warning"}`}>
            {t.status}
          </span>
        </li>
      ))}
    </ul>
  );
}
