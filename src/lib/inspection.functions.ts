import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { archiveInspectionPdf, checkIntegrity, sendInspectionPdf } from "@/lib/inspection.server";

const signer = z.object({
  name: z.string().trim().min(2).max(120),
  quality: z.string().max(120),
  consent: z.literal(true),
  image: z.string().max(300_000).startsWith("data:image/png;base64,"),
});

/** Signe la fiche (contenu verrouillé en base), puis archive son PDF. Un échec du PDF ne remet pas la signature en cause. */
export const signInspection = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) =>
    z
      .object({
        id: z.uuid(),
        revision: z.number().int(),
        photos: z.array(z.uuid()).max(60),
        client: signer.nullable(),
        staff: signer,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("sign_inspection", {
      p_id: data.id,
      p_revision: data.revision,
      p_photos: data.photos,
      p_client: data.client,
      p_staff: data.staff,
    });
    if (error) {
      // Devis annulé pendant la saisie : la tentative est inscrite au dossier, comme au démarrage.
      if (/devis/i.test(error.message)) {
        const { data: sheet } = await context.supabase.from("inspections").select("case_id").eq("id", data.id).maybeSingle();
        if (sheet) await context.supabase.rpc("reception_gate", { p_case: sheet.case_id });
      }
      throw new Error(error.message);
    }
    try {
      await archiveInspectionPdf(context.supabase, data.id, context.userId);
      return { pdf: true };
    } catch (cause) {
      console.error(
        "PDF de l’état des lieux non archivé",
        cause instanceof Error ? cause.message : cause,
      );
      return { pdf: false };
    }
  });

export const archiveInspection = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ id: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await archiveInspectionPdf(context.supabase, data.id, context.userId);
    return { pdf: true };
  });

export const verifyInspection = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ id: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => checkIntegrity(context.supabase, data.id));

export const emailInspection = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ id: z.uuid(), email: z.email().max(200) }).parse(input))
  .handler(async ({ data, context }) => sendInspectionPdf(context.supabase, data.id, data.email));
