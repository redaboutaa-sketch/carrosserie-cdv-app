import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readExpertise, type ExpertiseResult } from "./expertise.server";

const mimes: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Lit un rapport d’expertise déjà déposé dans l’espace privé du dossier ; réservé à l’administrateur. */
export const importExpertise = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ caseId: z.uuid(), path: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ data, context }): Promise<ExpertiseResult> => {
    const fail = (error: string): ExpertiseResult => ({ report: null, error });
    const admin = await context.supabase.rpc("has_role", { u: context.userId, r: "responsable" });
    if (admin.error || !admin.data) return fail("L’import d’une expertise est réservé à l’administrateur.");
    if (!data.path.startsWith(`${data.caseId}/expertises/`) || data.path.includes("..")) return fail("Fichier introuvable.");
    const mime = mimes[data.path.split(".").pop()?.toLowerCase() ?? ""];
    if (!mime) return fail("Format non pris en charge : importez un PDF ou une image (JPG, PNG, WebP).");
    const file = await context.supabase.storage.from("dossiers").download(data.path);
    if (file.error || !file.data) return fail("Le fichier du rapport est introuvable ou inaccessible.");
    if (file.data.size > 10 * 1024 * 1024) return fail("Le fichier dépasse 10 Mo.");
    const base64 = Buffer.from(await file.data.arrayBuffer()).toString("base64");
    return readExpertise({ base64, mime, name: data.path.split("/").pop() ?? "expertise" });
  });
