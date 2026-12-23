import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { createDocument } from "@/lib/quote-pdf";
import { companySchema, quoteArchiveFolder, type CompanyInfo, type Quote } from "@/lib/quotes";

const claimSchema = z.object({
  status: z.enum(["send", "in_progress", "unavailable", "uncertain", "error"]),
  attempt_id: z.uuid().optional(),
  quote: z.record(z.string(), z.unknown()).optional(),
  issuer: z.record(z.string(), z.unknown()).optional(),
  missing: z.array(z.string()).optional(),
  message: z.string().optional(),
});

export type QuoteEmailResult = {
  status: "sent" | "error" | "unavailable" | "in_progress" | "uncertain";
  message: string;
};

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}

export async function sendQuoteEmailForId(
  supabase: SupabaseClient<Database>,
  quoteId: string,
): Promise<QuoteEmailResult> {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const brevoKey = process.env["BREVO_API_KEY"];
  if (!lovableKey || !brevoKey) {
    return { status: "unavailable", message: "Envoi indisponible : la connexion Brevo est incomplète. Le PDF reste téléchargeable." };
  }

  const { data: rawClaim, error: claimError } = await supabase.rpc("claim_quote_send", {
    p_quote: quoteId,
  });
  if (claimError) return { status: "error", message: claimError.message };
  const claim = claimSchema.parse(rawClaim);
  if (claim.status === "unavailable") {
    return {
      status: "unavailable",
      message: `Envoi indisponible. Complétez : ${(claim.missing ?? []).join(", ")}. Le PDF reste téléchargeable.`,
    };
  }
  if (claim.status === "in_progress")
    return { status: "in_progress", message: "Un envoi est déjà en cours ; aucun doublon n’a été créé." };
  if (claim.status === "uncertain")
    return {
      status: "uncertain",
      message: "Résultat à vérifier : une relance est bloquée jusqu’à vérification de l’envoi précédent.",
    };
  if (claim.status === "error")
    return { status: "error", message: claim.message ?? "L’envoi n’a pas pu être préparé." };

  const attemptId = claim.attempt_id!;
  const quote = claim.quote as unknown as Quote;
  const issuer = companySchema.parse(claim.issuer) as CompanyInfo;
  const finish = async (status: "Envoyé" | "Échec" | "Résultat à vérifier", providerId = "", error = "") => {
    const { error: finishError } = await supabase.rpc("finish_quote_send", {
      p_quote: quoteId,
      p_attempt: attemptId,
      p_status: status,
      p_provider_id: providerId,
      p_error: error,
    });
    if (finishError) console.error("Impossible d’enregistrer le résultat Brevo du devis", finishError.message);
  };

  try {
    const pdf = await createDocument(
      {
        type: "Devis",
        number: quote.number,
        date: quote.created_at,
        customer_name: quote.customer_name,
        customer_address: quote.customer_address,
        customer_email: quote.customer_email,
        vehicle: quote.vehicle,
        lines: quote.lines,
        vat_rate: quote.vat_rate,
        accepted: quote.accepted_at,
        insurance: quote.insurance,
        template: quote.template,
      },
      issuer,
    );
    const attachment = pdf.output("datauristring").split(",")[1];
    if (!attachment) throw new Error("Le PDF n’a pas pu être préparé");
    const response = await fetch("https://connector-gateway.lovable.dev/brevo/smtp/email", {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": brevoKey,
      },
      body: JSON.stringify({
        sender: { name: issuer.company_name, email: "contact@carrosserie-cdv.fr" },
        replyTo: { email: "contact@carrosserie-cdv.fr", name: issuer.company_name },
        to: [{ email: quote.customer_email, name: quote.customer_name }],
        subject: `Devis ${quote.number} · ${issuer.company_name}`,
        textContent: `Bonjour ${quote.customer_name},\n\nVous trouverez votre devis ${quote.number} en pièce jointe pour votre véhicule ${quote.vehicle}.\n\nVotre accord peut être signé ou transmis par écrit. À bientôt !`,
        htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:28px;color:#17202a"><h1 style="font-size:22px;color:#1264a3">Votre devis ${escapeHtml(quote.number)}</h1><p>Bonjour ${escapeHtml(quote.customer_name)},</p><p>Vous trouverez votre devis en pièce jointe pour <strong>${escapeHtml(quote.vehicle)}</strong>.</p><p>Votre accord peut être signé ou transmis par écrit.</p><p>À bientôt !</p></div>`,
        attachment: [{ name: `Devis-${quote.number}.pdf`, content: attachment }],
        tags: [`devis-${quote.id}`, `envoi-${attemptId}`],
      }),
    });
    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`Brevo quote request failed [${response.status}]: ${errorBody}`);
      const message = `Échec Brevo (${response.status}) : ${errorBody.slice(0, 300)}`;
      await finish("Échec", "", message);
      return { status: "error", message };
    }
    const result = (await response.json()) as { messageId?: string };
    await finish("Envoyé", result.messageId ?? "");
    // Original conservé tel qu’il a été envoyé ; un échec d’archivage ne remet pas en cause l’envoi.
    try {
      const { error: archiveError } = await supabase.storage
        .from("archives")
        .upload(`${quoteArchiveFolder(quote.number)}/${attemptId}.pdf`, pdf.output("arraybuffer"), {
          contentType: "application/pdf",
        });
      if (archiveError) console.error("Archivage du devis envoyé impossible", archiveError.message);
    } catch (archiveError) {
      console.error("Archivage du devis envoyé impossible", archiveError);
    }
    return { status: "sent", message: `Brevo a accepté l’envoi du devis ${quote.number} à ${quote.customer_email}.` };
  } catch (error) {
    console.error("Résultat Brevo du devis incertain", error);
    await finish("Résultat à vérifier", "", "Coupure ou réponse illisible après la demande d’envoi.");
    return {
      status: "uncertain",
      message: "Résultat à vérifier : la connexion a été interrompue. Aucun nouvel envoi n’a été effectué.",
    };
  }
}
