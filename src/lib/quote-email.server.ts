import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { createDocument } from "@/lib/quote-pdf";
import { deliver, escapeHtml, MAIL_OFF, mailer } from "@/lib/mail.server";
import { finalPdf } from "@/lib/quote-final.server";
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

export async function sendQuoteEmailForId(
  supabase: SupabaseClient<Database>,
  quoteId: string,
): Promise<QuoteEmailResult> {
  const mail = mailer();
  if (!mail) return { status: "unavailable", message: `${MAIL_OFF} Le PDF reste téléchargeable.` };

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
    if (finishError) console.error("Impossible d’enregistrer le résultat d’envoi du devis", finishError.message);
  };

  try {
    // Le client reçoit le PDF figé à la finalisation ; les devis plus anciens sont remis en page.
    let bytes = await finalPdf(supabase, quote);
    const archived = !!bytes;
    if (!bytes) {
      const pdf = await createDocument({ ...quote, type: "Devis", date: quote.created_at, accepted: quote.accepted_at }, issuer);
      bytes = new Uint8Array(pdf.output("arraybuffer"));
    }
    const sent = await deliver(mail, {
      to: { email: quote.customer_email, name: quote.customer_name },
      company: issuer.company_name,
      subject: `Devis ${quote.number} · ${issuer.company_name}`,
      text: `Bonjour ${quote.customer_name},\n\nVous trouverez votre devis ${quote.number} en pièce jointe pour votre véhicule ${quote.vehicle}.\n\nVotre accord peut être signé ou transmis par écrit. À bientôt !`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:28px;color:#17202a"><h1 style="font-size:22px;color:#1264a3">Votre devis ${escapeHtml(quote.number)}</h1><p>Bonjour ${escapeHtml(quote.customer_name)},</p><p>Vous trouverez votre devis en pièce jointe pour <strong>${escapeHtml(quote.vehicle)}</strong>.</p><p>Votre accord peut être signé ou transmis par écrit.</p><p>À bientôt !</p></div>`,
      attachment: { name: `Devis-${quote.number}.pdf`, bytes },
      tags: [`devis-${quote.id}`, `envoi-${attemptId}`],
      key: `devis-${attemptId}`,
    });
    if (sent.status === "refused") {
      const message = `L’e-mail n’est pas parti : ${sent.reason}`;
      await finish("Échec", "", message);
      return { status: "error", message };
    }
    if (sent.status === "uncertain") {
      await finish("Résultat à vérifier", "", "Coupure ou réponse illisible après la demande d’envoi.");
      return { status: "uncertain", message: "Résultat à vérifier : la connexion a été interrompue. Aucun nouvel envoi n’a été effectué." };
    }
    await finish("Envoyé", sent.id);
    if (!archived) {
      // Original conservé tel qu’il a été envoyé ; un échec d’archivage ne remet pas en cause l’envoi.
      try {
        const kept = await supabase.storage.from("archives").upload(`${quoteArchiveFolder(quote.number)}/${attemptId}.pdf`, bytes, { contentType: "application/pdf" });
        if (kept.error) throw kept.error;
      } catch (e) {
        console.error("Archivage du devis envoyé impossible", quote.id, e instanceof Error ? e.message : "");
      }
    }
    return { status: "sent", message: `Devis ${quote.number} remis au service d’envoi pour ${quote.customer_email}.` };
  } catch (error) {
    // Rien n’a été remis au service d’envoi : la préparation du document a échoué.
    const message = error instanceof Error ? error.message.slice(0, 300) : "Préparation de l’envoi impossible";
    await finish("Échec", "", message);
    return { status: "error", message };
  }
}
