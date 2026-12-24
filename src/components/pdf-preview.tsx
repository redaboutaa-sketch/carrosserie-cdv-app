import { useEffect, useRef, useState } from "react";
import { Download, Eye, Printer } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** Aperçu d’un document PDF avant téléchargement ou impression ; rien n’est envoyé ni enregistré. */
export function PdfPreviewButton({ label = "Aperçu", build }: { label?: string; build: () => Promise<{ blob: Blob; name: string }> }) {
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => () => void (file && URL.revokeObjectURL(file.url)), [file]);
  return (
    <>
      <button
        type="button"
        className="button secondary small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const { blob, name } = await build();
            setFile({ url: URL.createObjectURL(blob), name });
          } catch {
            toast.error("L’aperçu n’a pas pu être préparé");
          }
          setBusy(false);
        }}
      >
        <Eye size={14} /> {label}
      </button>
      {file && (
        <Dialog open onOpenChange={(o) => !o && setFile(null)}>
          <DialogContent className="quote-dialog pdf-preview">
            <DialogTitle>Aperçu · {file.name}</DialogTitle>
            <DialogDescription>Vérifiez le document, puis imprimez-le ou téléchargez-le.</DialogDescription>
            <iframe ref={frame} src={file.url} title={`Aperçu de ${file.name}`} />
            <div className="quote-actions">
              <button
                type="button"
                className="button secondary small"
                onClick={() => {
                  try {
                    frame.current?.contentWindow?.focus();
                    frame.current?.contentWindow?.print();
                  } catch {
                    window.open(file.url, "_blank", "noopener");
                  }
                }}
              >
                <Printer size={14} /> Imprimer
              </button>
              <a className="button primary small" href={file.url} download={file.name}>
                <Download size={14} /> Télécharger
              </a>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
