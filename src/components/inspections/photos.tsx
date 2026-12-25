import { useState } from "react";
import { Camera, ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { dateTime, guidedSlots, photoSlots, type Photo, type PhotoSlot } from "@/lib/inspections";
import { errorText, openOriginal, type usePhotoActions } from "./use-inspection";

type Actions = ReturnType<typeof usePhotoActions>;
type Url = (p: Photo) => string;

export function Thumb({
  photo,
  url,
  label,
  onRemove,
}: {
  photo: Photo;
  url: Url;
  label: string;
  onRemove?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const src = url(photo);
  return (
    <figure className="edl-thumb">
      <button
        type="button"
        className="edl-thumb-open"
        onClick={() => void openOriginal(photo)}
        aria-label={`Agrandir : ${label}`}
      >
        {src ? (
          <img src={src} alt={label} loading="lazy" />
        ) : (
          <LoaderCircle className="edl-spin" size={20} />
        )}
      </button>
      <figcaption>{dateTime(photo.taken_at)}</figcaption>
      {onRemove && (
        <button
          type="button"
          className="edl-thumb-remove"
          aria-label={`Supprimer la photo : ${label}`}
          disabled={busy}
          onClick={async () => {
            if (!window.confirm("Supprimer cette photo ?")) return;
            setBusy(true);
            try {
              await onRemove();
            } catch (e) {
              toast.error(errorText(e, "La photo n’a pas pu être supprimée"));
              setBusy(false);
            }
          }}
        >
          <Trash2 size={16} />
        </button>
      )}
    </figure>
  );
}

/** Deux entrées : l’appareil photo de la tablette ou du téléphone, et l’import de fichiers existants. */
export function PhotoButtons({
  actions,
  slot,
  damageId,
  label,
}: {
  actions: Actions;
  slot: PhotoSlot;
  damageId?: string;
  label: string;
}) {
  const [busy, setBusy] = useState(0);
  async function send(files: FileList | null) {
    const list = [...(files ?? [])];
    setBusy((n) => n + list.length);
    for (const file of list) {
      try {
        await actions.add(slot, file, damageId);
      } catch (e) {
        toast.error(errorText(e, "La photo n’a pas pu être ajoutée"));
      }
      setBusy((n) => n - 1);
    }
  }
  const input = (capture: boolean) => (
    <input
      type="file"
      accept="image/*"
      {...(capture ? { capture: "environment" as const } : { multiple: true })}
      disabled={busy > 0}
      aria-label={`${capture ? "Prendre une photo" : "Importer des photos"} : ${label}`}
      onChange={(e) => {
        const field = e.currentTarget;
        void send(field.files).finally(() => (field.value = ""));
      }}
    />
  );
  return (
    <div className="edl-photo-buttons">
      <label className="button primary">
        {busy ? <LoaderCircle className="edl-spin" size={18} /> : <Camera size={18} />}{" "}
        {busy ? "Envoi…" : "Photo"}
        {input(true)}
      </label>
      <label className="button secondary">
        <ImagePlus size={18} /> Importer
        {input(false)}
      </label>
    </div>
  );
}

export function PhotoSlots({
  photos,
  url,
  actions,
}: {
  photos: Photo[];
  url: Url;
  actions: Actions;
}) {
  return (
    <div className="edl-slots">
      {([...guidedSlots, "supplementaire"] as PhotoSlot[]).map((slot) => {
        const own = photos.filter((p) => p.slot === slot);
        return (
          <section key={slot} className={`edl-slot ${own.length ? "filled" : ""}`} data-slot={slot}>
            <h3>
              {photoSlots[slot]}{" "}
              {own.length > 0 && <span className="badge success">{own.length}</span>}
            </h3>
            <div className="edl-thumbs">
              {own.map((p) => (
                <Thumb
                  key={p.id}
                  photo={p}
                  url={url}
                  label={photoSlots[slot]}
                  onRemove={() => actions.remove([p])}
                />
              ))}
              {!own.length && (
                <div className="edl-slot-empty">
                  <Camera size={26} />
                </div>
              )}
            </div>
            <PhotoButtons actions={actions} slot={slot} label={photoSlots[slot]} />
          </section>
        );
      })}
    </div>
  );
}
