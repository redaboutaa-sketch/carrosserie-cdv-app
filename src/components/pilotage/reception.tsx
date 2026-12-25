import { useQuery } from "@tanstack/react-query";
import { Camera, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { damageTypes, dateTime, numbered, parseData, photoSlots, type Photo } from "@/lib/inspections";
import { viewLabels } from "@/lib/vehicle-silhouettes";
import { VehicleDiagram } from "@/components/inspections/vehicle-diagram";
import { Thumb } from "@/components/inspections/photos";
import { usePhotoUrls } from "@/components/inspections/use-inspection";
import type { TaskPrefill } from "./task-form";

/** Dommages et photos de la réception signée. Lecture seule : la fiche signée n’est jamais modifiée d’ici. */
export function useReception(caseId: string) {
  return useQuery({
    queryKey: ["reception", caseId],
    enabled: !DEMO_BUILD,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("case_reception", { p_case: caseId });
      if (error) throw new Error(error.message);
      if (!data) return null;
      const raw = data as unknown as { signed_at: string; version: number; photos: Photo[] };
      const { body, damages } = parseData(data);
      return { signed_at: raw.signed_at, version: raw.version, photos: raw.photos, body, damages };
    },
  });
}

export function ReceptionPanel({ caseId, only, onCreate }: { caseId: string; only?: string[]; onCreate?: (prefill: TaskPrefill) => void }) {
  const q = useReception(caseId);
  const photos = q.data?.photos ?? [];
  const url = usePhotoUrls(photos);
  if (DEMO_BUILD) return <div className="empty-small">Les états des lieux sont disponibles dans l’application réelle.</div>;
  if (q.isLoading) return <div className="empty-small">Chargement de la réception…</div>;
  if (q.isError) return <div className="empty-small">La réception n’a pas pu être chargée.</div>;
  if (!q.data) return <div className="empty-small">Aucun état des lieux de réception signé pour ce véhicule.</div>;
  const all = numbered(q.data.damages);
  const marks = only?.length ? all.filter((m) => only.includes(m.damage.id)) : all;
  const general = only?.length ? [] : photos.filter((p) => p.slot !== "dommage");
  return (
    <div className="pil-reception">
      <p className="form-hint">Réception signée le {dateTime(q.data.signed_at)} · version {q.data.version}. Consultation seule.</p>
      <VehicleDiagram body={q.data.body} marks={marks} />
      <ul className="edl-damages">
        {marks.map(({ damage, number }) => (
          <li key={damage.id}>
            <span className="edl-number">{number}</span>
            <div className="edl-damage-fields">
              <b>{damageTypes[damage.type]} · {viewLabels[damage.view]}</b>
              {damage.note && <p>{damage.note}</p>}
              <div className="edl-thumbs">
                {photos.filter((p) => p.damage_id === damage.id).map((p) => <Thumb key={p.id} photo={p} url={url} label={`Dommage n° ${number}`} />)}
              </div>
              {onCreate && (
                <button type="button" className="button secondary small" onClick={() => onCreate({ title: `${damageTypes[damage.type]} · ${damage.note || viewLabels[damage.view]}`.slice(0, 200), category: "Réparation carrosserie", damage_ids: [damage.id] })}>
                  <Plus size={15} /> Créer l’intervention
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!marks.length && <div className="empty-small">Aucun dommage signalé à la réception.</div>}
      {general.length > 0 && (
        <>
          <h3><Camera size={15} /> Photos de réception</h3>
          <div className="edl-thumbs">{general.map((p) => <Thumb key={p.id} photo={p} url={url} label={photoSlots[p.slot]} />)}</div>
        </>
      )}
    </div>
  );
}
