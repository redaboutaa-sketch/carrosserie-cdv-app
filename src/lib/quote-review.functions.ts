import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const line = z.object({
  kind: z.string().max(40),
  label: z.string().max(300),
  qty: z.number(),
  unit_price: z.number(),
});
const input = z.object({
  number: z.string().max(40),
  customer_name: z.string().max(200),
  customer_email: z.string().max(200),
  customer_address: z.string().max(400),
  vehicle: z.string().max(200),
  status: z.string().max(40),
  vat_rate: z.number(),
  accepted_method: z.string().max(40).nullable(),
  sent: z.boolean(),
  lines: z.array(line).max(80),
});

/** Résumé IA d'aide avant facturation : ne décide rien, la confirmation reste humaine. */
export const reviewQuote = createServerFn({ method: "POST" })
  .inputValidator((d) => input.parse(d))
  .handler(async ({ data }) => {
    const { streamResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
    try {
      const stream = await streamResponse({
        model: "openai/gpt-6-astra",
        instructions:
          "Tu assistes une carrosserie française avant la facturation d'un devis. Réponds en français, en texte simple, au plus 8 lignes : 1) une phrase de résumé des montants (HT, TVA, TTC) ; 2) une liste « À vérifier » des points concrets (coordonnées client manquantes, lignes à 0 €, quantités inhabituelles, pièces sans référence, devis non envoyé, cohérence avec les tarifs T1 95 €, T2/T3 105 €, peinture 85 €, ingrédients 75 €). Ne invente aucune donnée. Termine par « Confirmation humaine requise avant facturation. »",
        input: JSON.stringify(data),
      });
      let text = "";
      for await (const e of stream) if (e.type === "response.output_text.delta") text += e.delta;
      return { text: text.trim(), error: null as string | null };
    } catch (e) {
      console.error("reviewQuote", e);
      const msg =
        e instanceof GatewayError && e.httpStatus === 402
          ? "Crédits IA épuisés : le résumé n’est pas disponible."
          : e instanceof GatewayError && e.httpStatus === 429
            ? "Trop de demandes, réessayez dans un instant."
            : "Le résumé n’a pas pu être généré.";
      return { text: "", error: msg };
    }
  });
