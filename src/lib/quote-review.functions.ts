import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { AiError, getAiProvider } from "@/lib/ai/provider.server";
import {
  buildReviewPayload,
  formatReview,
  REVIEW_SYSTEM_PROMPT,
  reviewResponseSchema,
  takeReviewToken,
} from "@/lib/quote-review.server";
import { applicableRates, isoDay, type ServiceRate } from "@/lib/rates";
import { type QuoteLine } from "@/lib/quotes";

/**
 * Résumé IA d'aide avant facturation : ne décide rien, la confirmation reste humaine.
 * Le devis et la grille tarifaire sont relus côté serveur avec les droits de l'utilisateur connecté (RLS),
 * puis minimisés (aucune donnée personnelle) avant l'appel au fournisseur IA.
 */
export const reviewQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ quoteId: z.uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const fail = (error: string) => ({ text: "", error: error as string | null });
    if (process.env["AI_REVIEW_ENABLED"] !== "true") return fail("Le résumé IA est désactivé sur ce serveur.");
    const office = await context.supabase.rpc("is_office");
    if (office.error || !office.data) return fail("Le résumé IA est réservé à l’accueil et au responsable.");
    if (!takeReviewToken(context.userId)) return fail("Trop de demandes, réessayez dans quelques minutes.");
    const [quote, rates] = await Promise.all([
      context.supabase
        .from("quotes")
        .select("customer_name,customer_email,customer_address,vehicle,status,vat_rate,accepted_method,sent_at,lines")
        .eq("id", data.quoteId)
        .maybeSingle(),
      context.supabase.from("service_rates").select("*").order("created_at", { ascending: false }).limit(1000),
    ]);
    if (quote.error || rates.error || !quote.data) return fail("Ce devis est introuvable ou inaccessible.");
    const grid = applicableRates(rates.data as unknown as ServiceRate[], isoDay(), "Tous").map(
      (r) => `${r.label} ${r.price} € HT (${r.pricing === "Horaire" ? "par heure" : "forfait"})`,
    );
    const payload = buildReviewPayload(
      { ...quote.data, lines: quote.data.lines as unknown as QuoteLine[] },
      grid,
    );
    try {
      const result = await getAiProvider().completeJson({
        task: "quote-review",
        system: REVIEW_SYSTEM_PROMPT,
        user: JSON.stringify(payload),
        schema: reviewResponseSchema,
      });
      return { text: formatReview(result.data), error: null as string | null };
    } catch (e) {
      console.error("reviewQuote", e instanceof AiError ? `${e.kind} ${e.httpStatus ?? ""}` : e);
      if (!(e instanceof AiError)) return fail("Le résumé n’a pas pu être généré.");
      switch (e.kind) {
        case "credits":
          return fail("Crédits IA épuisés : le résumé n’est pas disponible.");
        case "rate_limited":
          return fail("Trop de demandes, réessayez dans un instant.");
        case "disabled":
        case "not_configured":
          return fail("Le résumé IA n’est pas configuré sur ce serveur.");
        case "timeout":
          return fail("Le service IA n’a pas répondu à temps. Réessayez plus tard.");
        default:
          return fail("Le résumé n’a pas pu être généré.");
      }
    }
  });
