import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { preparePhoto } from "@/lib/photo";
import {
  BUCKET,
  compactPath,
  parseContext,
  parseData,
  type ChecklistItem,
  type Inspection,
  type InspectionData,
  type InspectionKind,
  type Photo,
  type PhotoSlot,
  type Signature,
} from "@/lib/inspections";
import type { Json } from "@/integrations/supabase/types";

export const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

async function rows<T>(
  query: PromiseLike<{ data: T | null; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}
const toInspection = (r: Record<string, unknown>) =>
  ({
    ...r,
    data: parseData(r["data"]),
    snapshot: r["snapshot"] ? parseContext(r["snapshot"]) : null,
  }) as unknown as Inspection;

export function useInspection(id: string) {
  return useQuery({
    queryKey: ["inspection", id],
    // Une fiche rouverte repart toujours de la version enregistrée, jamais d'une copie gardée en mémoire.
    gcTime: 0,
    queryFn: async () => {
      const raw = await rows(supabase.from("inspections").select("*").eq("id", id).maybeSingle());
      if (!raw) throw new Error("Fiche introuvable ou accès refusé");
      const inspection = toInspection(raw);
      const receptionId = inspection.reception_id;
      const photoOf = (key: string) =>
        rows(
          supabase.from("inspection_photos").select("*").eq("inspection_id", key).order("taken_at"),
        ) as Promise<Photo[]>;
      const [photos, signatures, context, versions, events, emails, reception, receptionPhotos] =
        await Promise.all([
          photoOf(id),
          rows(
            supabase
              .from("inspection_signatures")
              .select("*")
              .eq("inspection_id", id)
              .order("party"),
          ) as Promise<Signature[]>,
          inspection.snapshot ??
            rows(supabase.rpc("inspection_context", { p_case: inspection.case_id })).then(
              parseContext,
            ),
          rows(
            supabase
              .from("inspections")
              .select("id,version,status,signed_at")
              .eq("case_id", inspection.case_id)
              .eq("kind", inspection.kind)
              .order("version", { ascending: false }),
          ),
          rows(
            supabase
              .from("inspection_events")
              .select("id,action,detail,version,actor_id,created_at")
              .eq("case_id", inspection.case_id)
              .eq("kind", inspection.kind)
              .order("id", { ascending: false })
              .limit(100),
          ),
          rows(
            supabase
              .from("inspection_emails")
              .select("id,recipient,status,created_at")
              .eq("inspection_id", id)
              .order("created_at", { ascending: false }),
          ),
          receptionId
            ? rows(supabase.from("inspections").select("*").eq("id", receptionId).single()).then(
                (r) => toInspection(r as unknown as Record<string, unknown>),
              )
            : null,
          receptionId ? photoOf(receptionId) : [],
        ]);
      return {
        inspection,
        photos,
        signatures,
        context,
        versions,
        events,
        emails,
        reception,
        receptionPhotos,
      };
    },
  });
}
export type InspectionBundle = NonNullable<ReturnType<typeof useInspection>["data"]>;

export function useChecklist(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["inspection-checklist"],
    queryFn: () =>
      rows(
        supabase
          .from("inspection_checklist")
          .select("id,label,scope,position,phase")
          .eq("active", true)
          .order("position"),
      ) as Promise<ChecklistItem[]>,
  });
}

/** Adresses temporaires des vignettes ; renouvelées avant leur expiration. */
export function usePhotoUrls(photos: Photo[]) {
  const paths = photos.map((p) => compactPath(p.path)).sort();
  const q = useQuery({
    queryKey: ["inspection-photo-urls", paths],
    enabled: paths.length > 0,
    staleTime: 40 * 60_000,
    refetchInterval: 45 * 60_000,
    placeholderData: (old) => old,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
      if (error) throw error;
      return Object.fromEntries(data.map((d) => [d.path ?? "", d.signedUrl]));
    },
  });
  return (p: Photo) => q.data?.[compactPath(p.path)] ?? "";
}

export async function openOriginal(p: Photo) {
  const tab = window.open("", "_blank");
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(p.path, 300);
  if (tab && data) tab.location.href = data.signedUrl;
  else tab?.close();
}

export function usePhotoActions(inspection: Inspection) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["inspection", inspection.id] });
  return {
    async add(slot: PhotoSlot, file: File, damageId?: string) {
      const { full, compact } = await preparePhoto(file);
      const path = `${inspection.case_id}/${inspection.id}/${crypto.randomUUID()}.jpg`;
      const bucket = supabase.storage.from(BUCKET);
      const opts = { contentType: "image/jpeg" };
      const results = await Promise.all([
        bucket.upload(path, full, opts),
        bucket.upload(compactPath(path), compact, opts),
      ]);
      const failed = results.find((r) => r.error);
      if (failed)
        throw new Error("La photo n’a pas pu être envoyée. Vérifiez la connexion puis réessayez.");
      const { error } = await supabase.rpc("add_inspection_photo", {
        p_id: inspection.id,
        p_slot: slot,
        p_path: path,
        ...(damageId ? { p_damage: damageId } : {}),
      });
      if (error) throw new Error(error.message);
      await refresh();
    },
    async remove(photos: Photo[]) {
      for (const p of photos) {
        const { error } = await supabase.rpc("remove_inspection_photo", { p_photo: p.id });
        if (error) throw new Error(error.message);
      }
      // Les fichiers d’une version signée restent en place : la base refuse leur suppression.
      const own = photos.filter((p) => p.path.split("/")[1] === inspection.id);
      if (own.length)
        await supabase.storage
          .from(BUCKET)
          .remove(own.flatMap((p) => [p.path, compactPath(p.path)]));
      await refresh();
    },
  };
}

export type SaveState = "saved" | "saving" | "error" | "conflict";

/** Brouillon enregistré automatiquement, une écriture à la fois ; une coupure réseau est réessayée jusqu’au succès. */
export function useDraft(inspection: Inspection) {
  const [data, setData] = useState(inspection.data);
  const [state, setState] = useState<SaveState>("saved");
  const latest = useRef(inspection.data);
  const revision = useRef(inspection.revision);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const running = useRef<Promise<boolean> | null>(null);
  const blocked = useRef(false);
  const id = inspection.id;

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    if (running.current) return running.current;
    const task = (async () => {
      // Rend la main d’abord : sinon, sans rien à enregistrer, la tâche finirait avant d’être mémorisée et resterait affichée « en cours ».
      await Promise.resolve();
      try {
        while (dirty.current && !blocked.current) {
          dirty.current = false;
          setState("saving");
          const { data: next, error } = await supabase.rpc("save_inspection", {
            p_id: id,
            p_revision: revision.current,
            p_data: latest.current as unknown as Json,
          });
          if (error) {
            dirty.current = true;
            blocked.current = /autre appareil|est signée|introuvable/.test(error.message);
            setState(blocked.current ? "conflict" : "error");
            if (!blocked.current) timer.current = setTimeout(() => void flush(), 5000);
            return false;
          }
          revision.current = next;
        }
        if (!blocked.current) setState("saved");
        return !blocked.current;
      } finally {
        running.current = null;
      }
    })();
    running.current = task;
    return task;
  }, [id]);

  const change = useCallback(
    (patch: Partial<InspectionData> | ((d: InspectionData) => Partial<InspectionData>)) => {
      latest.current = {
        ...latest.current,
        ...(typeof patch === "function" ? patch(latest.current) : patch),
      };
      dirty.current = true;
      setData(latest.current);
      setState("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 700);
    },
    [flush],
  );
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (!dirty.current && !running.current) return;
      void flush();
      e.preventDefault();
    };
    const hide = () => void (document.visibilityState === "hidden" && dirty.current && flush());
    window.addEventListener("beforeunload", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("visibilitychange", hide);
      if (dirty.current) void flush();
    };
  }, [flush]);
  return { data, change, state, flush, revision };
}
export type Draft = ReturnType<typeof useDraft>;

export type ListRow = Pick<
  Inspection,
  "id" | "case_id" | "kind" | "version" | "status" | "signed_at" | "updated_at"
> & { pdf_path: string | null };
export function useInspectionList(enabled: boolean) {
  return useQuery({
    queryKey: ["inspections"],
    enabled,
    queryFn: async () => {
      const all: ListRow[] = [];
      for (let from = 0; ; from += 500) {
        const page = (await rows(
          supabase
            .from("inspections")
            .select("id,case_id,kind,version,status,signed_at,updated_at,pdf_path")
            .in("status", ["brouillon", "signe"])
            .order("id")
            .range(from, from + 499),
        )) as ListRow[];
        all.push(...page);
        if (page.length < 500) return all;
      }
    },
  });
}
export async function startInspection(caseId: string, kind: InspectionKind) {
  if (kind === "reception") {
    // Refus expliqué à l’écran et inscrit au dossier ; la base refuserait de toute façon la création de la fiche.
    const gate = (await rows(supabase.rpc("reception_gate", { p_case: caseId }))) as { allowed: boolean; code: string; message: string };
    if (!gate.allowed && gate.code !== "deja_recu") throw new Error(gate.message);
  }
  return rows(supabase.rpc("start_inspection", { p_case: caseId, p_kind: kind }));
}
