import { useEffect, useState } from "react";
import { ArrowRight, FileText, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { LegalHold } from "@/components/retention-settings";

export function Documents({
  caseId,
  pdfOnly = false,
  canUpload,
}: {
  caseId: string;
  pdfOnly?: boolean;
  canUpload: boolean;
}) {
  const [files, setFiles] = useState<{ name: string; url: string }[]>([]),
    [loading, setLoading] = useState(false);
  useEffect(() => {
    if (DEMO_BUILD) return;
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
            // `id` est nul pour un sous-dossier (expertises, pièces).
            .filter((f) => f.id && (!pdfOnly || f.name.endsWith(".pdf")))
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
  }, [caseId, DEMO_BUILD, pdfOnly]);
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
      if (DEMO_BUILD) {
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
      {!pdfOnly && <LegalHold caseId={caseId} />}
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
            PDF, JPG, PNG, WebP · 10 Mo maximum{DEMO_BUILD ? " · Démonstration temporaire" : ""}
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
