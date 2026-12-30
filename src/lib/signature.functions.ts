import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { documensoConfig } from "@/lib/documenso.server";
import { cancelSignature, remindSignature, sendForSignature, syncSignature } from "@/lib/signature.server";

/** Ne renvoie que l’activation, jamais l’adresse ni les clés. */
export const signatureSetup = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .handler(async () => {
    const config = documensoConfig();
    return { enabled: !!config, test: !!config && !config.live };
  });

export const sendQuoteForSignature = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ quoteId: z.uuid(), email: z.string().max(254), amount: z.number() }).parse(input))
  .handler(async ({ data, context }) => sendForSignature(context.supabase, data));

export const remindQuoteSignature = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ id: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    // Lecture avec les droits de l’appelant : un compte non autorisé ne trouve rien.
    const { data: row } = await context.supabase.from("signature_requests").select("id").eq("id", data.id).maybeSingle();
    return row ? remindSignature(context.supabase, data.id) : { ok: false, message: "Demande introuvable" };
  });

export const cancelQuoteSignature = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ id: z.uuid(), reason: z.string().max(300) }).parse(input))
  .handler(async ({ data, context }) => cancelSignature(context.supabase, data.id, data.reason));

/** Recontrôle les demandes non closes d’un devis, dont les révocations en attente après une annulation ou une nouvelle version. */
export const refreshQuoteSignature = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ quoteId: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (!documensoConfig()) return { ok: true, message: "" };
    const { data: rows } = await context.supabase.from("signature_requests").select("id").eq("quote_id", data.quoteId).in("status", ["preparation", "envoye", "consulte", "signe", "annulation", "expire"]);
    const results = await Promise.allSettled((rows ?? []).map((r) => syncSignature(r.id)));
    return results.some((r) => r.status === "rejected") ? { ok: false, message: "Documenso est momentanément injoignable : l’état affiché est le dernier connu." } : { ok: true, message: "État à jour" };
  });
