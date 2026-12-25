import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/workshop-dialogs";
import { damageTypes, numbered, type Damage, type DamageType, type Photo } from "@/lib/inspections";
import { viewLabels, type BodyType, type View } from "@/lib/vehicle-silhouettes";
import { PhotoButtons, Thumb } from "./photos";
import { errorText, type Draft, type usePhotoActions } from "./use-inspection";
import { VehicleDiagram, type Mark } from "./vehicle-diagram";

/** Schéma interactif et liste des dommages de la fiche en cours. `before` : repères de la réception, affichés mais non modifiables. */
export function DamageEditor({
  draft,
  body,
  before = [],
  photos,
  url,
  actions,
}: {
  draft: Draft;
  body: BodyType;
  before?: Mark[];
  photos: Photo[];
  url: (p: Photo) => string;
  actions: ReturnType<typeof usePhotoActions>;
}) {
  const [place, setPlace] = useState<{ view: View; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const own = numbered(draft.data.damages, before.length);
  const update = (id: string, patch: Partial<Damage>) =>
    draft.change((d) => ({
      damages: d.damages.map((x) => (x.id === id ? { ...x, ...patch } : x)),
    }));
  const select = (id: string) => {
    setSelected(id);
    document
      .getElementById(`dommage-${id}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  return (
    <>
      <p className="edl-help">
        Appuyez sur le véhicule à l’endroit du dommage, puis choisissez son type.
      </p>
      <VehicleDiagram
        body={body}
        marks={[...before, ...own.map((m) => ({ ...m, isNew: before.length > 0 }))]}
        selected={selected}
        onSelect={select}
        onPlace={(view, x, y) =>
          draft.data.damages.length >= 60
            ? toast.error("Maximum 60 dommages par fiche")
            : setPlace({ view, x, y })
        }
      />
      {place && (
        <Modal
          title="Type de dommage"
          description={`Repère n° ${before.length + own.length + 1} · ${viewLabels[place.view]}`}
          close={() => setPlace(null)}
        >
          <div className="edl-types">
            {(Object.entries(damageTypes) as [DamageType, string][]).map(([type, label]) => (
              <button
                type="button"
                key={type}
                className="button secondary"
                onClick={() => {
                  const id = crypto.randomUUID();
                  draft.change((d) => ({
                    damages: [...d.damages, { id, ...place, type, note: "" }],
                  }));
                  setPlace(null);
                  setSelected(id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </Modal>
      )}
      <ul className="edl-damages">
        {own.map(({ damage, number }) => {
          const shots = photos.filter((p) => p.damage_id === damage.id);
          return (
            <li
              key={damage.id}
              id={`dommage-${damage.id}`}
              className={selected === damage.id ? "selected" : ""}
            >
              <span className={`edl-number ${before.length ? "new" : ""}`}>{number}</span>
              <div className="edl-damage-fields">
                <div className="form-grid">
                  <label className="form-field">
                    <span>Type · {viewLabels[damage.view]}</span>
                    <select
                      value={damage.type}
                      onChange={(e) => update(damage.id, { type: e.target.value as DamageType })}
                    >
                      {Object.entries(damageTypes).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Description</span>
                    <input
                      value={damage.note}
                      maxLength={500}
                      placeholder="Ex. aile avant, 10 cm"
                      onChange={(e) => update(damage.id, { note: e.target.value })}
                    />
                  </label>
                </div>
                <div className="edl-thumbs">
                  {shots.map((p) => (
                    <Thumb
                      key={p.id}
                      photo={p}
                      url={url}
                      label={`Dommage n° ${number}`}
                      onRemove={() => actions.remove([p])}
                    />
                  ))}
                </div>
                <div className="edl-row">
                  <PhotoButtons
                    actions={actions}
                    slot="dommage"
                    damageId={damage.id}
                    label={`Dommage n° ${number}`}
                  />
                  <button
                    type="button"
                    className="button secondary edl-danger"
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `Supprimer le dommage n° ${number}${shots.length ? " et ses photos" : ""} ?`,
                        )
                      )
                        return;
                      try {
                        await actions.remove(shots);
                        draft.change((d) => ({
                          damages: d.damages.filter((x) => x.id !== damage.id),
                        }));
                      } catch (e) {
                        toast.error(errorText(e, "Le dommage n’a pas pu être supprimé"));
                      }
                    }}
                  >
                    <Trash2 size={18} /> Supprimer
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {!own.length && (
        <p className="empty-small">
          {before.length ? "Aucun nouveau dommage constaté." : "Aucun dommage signalé."}
        </p>
      )}
    </>
  );
}
