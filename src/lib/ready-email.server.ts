import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { brevoHeaders, brevoUrl } from "@/lib/brevo.server";
import { deliver, escapeHtml, MAIL_OFF, mailer } from "@/lib/mail.server";
import { readyEmailSubject, readyEmailText } from "@/lib/workshop";

const vehicleSchema = z.object({
  client_name: z.string(),
  plate: z.string(),
  brand: z.string(),
  model: z.string(),
});
const claimSchema = z.object({
  status: z.enum([
    "send",
    "not_ready",
    "already_sent",
    "in_progress",
    "missing_recipient",
    "ignored",
    "uncertain",
  ]),
  attempt_id: z.uuid().nullable().optional(),
  case_id: z.uuid().optional(),
  recipient: z.string().optional(),
  provider_id: z.string().optional(),
  attempted_at: z.string().nullable().optional(),
  returned_at: z.string().nullable().optional(),
  client_name: z.string().optional(),
  plate: z.string().optional(),
  brand: z.string().optional(),
  model: z.string().optional(),
});

export async function sendReadyEmailForCase(
  supabase: SupabaseClient<Database>,
  caseId: string,
  manual = false,
) {
  const { data: rawClaim, error: claimError } = await supabase.rpc("claim_ready_email", {
    p_case: caseId,
    p_manual: manual,
  });
  if (claimError) {
    console.error("Impossible de préparer l’e-mail de fin de travaux", claimError.message);
    return { caseId, emailStatus: "error", message: "La notification client n’a pas pu être préparée." };
  }
  const claim = claimSchema.parse(rawClaim);
  if (claim.status === "missing_recipient")
    return {
      caseId,
      emailStatus: "missing_recipient",
      message: "Corrigez ou ajoutez l’adresse e-mail sur la fiche client, puis utilisez « Réessayer l’envoi ».",
    };
  if (claim.status === "already_sent")
    return { caseId, emailStatus: "already_sent", message: "Aucun doublon : l’e-mail de ce dossier est déjà parti." };
  if (claim.status === "in_progress")
    return { caseId, emailStatus: "in_progress", message: "Un envoi est déjà en cours ; aucun doublon n’a été créé." };
  if (claim.status === "not_ready")
    return { caseId, emailStatus: "not_ready", message: "Aucun e-mail envoyé : le contrôle qualité du véhicule doit d’abord être conforme." };
  if (claim.status === "ignored")
    return { caseId, emailStatus: "ignored", message: "Aucun envoi automatique sur un dossier déjà restitué." };

  const mail = mailer();
  // Seul Brevo permet de retrouver un envoi ; par SMTP, la vérification se fait dans la boîte d’envoi ou auprès du client.
  const key = mail?.kind === "brevo" ? mail.brevo : null;
  const finish = async (status: "Envoyé" | "Échec" | "Résultat à vérifier", providerId = "", error = "", attemptId = claim.attempt_id!) => {
    const { error: finishError } = await supabase.rpc("finish_ready_email", {
      p_case: caseId,
      p_attempt: attemptId,
      p_status: status,
      p_provider_id: providerId,
      p_error: error,
    });
    if (finishError) console.error("Impossible d’enregistrer le résultat d’envoi", finishError.message);
  };

  const vehicle = vehicleSchema.parse(claim);
  const returned = Boolean(claim.returned_at);
  if (claim.status === "uncertain") {
    if (!key || !claim.attempt_id)
      return { caseId, emailStatus: "uncertain", message: "Résultat à vérifier : vérifiez auprès du client s’il a reçu l’e-mail. Aucune relance effectuée." };
    try {
      let foundId = "";
      if (claim.provider_id) {
        const response = await fetch(
          brevoUrl(key, `smtp/emails/${encodeURIComponent(claim.provider_id)}`),
          { headers: brevoHeaders(key), redirect: "manual" },
        );
        if (response.ok) foundId = claim.provider_id;
      } else if (claim.recipient) {
        const response = await fetch(
          brevoUrl(key, `smtp/emails?email=${encodeURIComponent(claim.recipient)}&limit=10&sort=desc`),
          { headers: brevoHeaders(key), redirect: "manual" },
        );
        if (response.ok) {
          const body = (await response.json()) as {
            transactionalEmails?: { messageId?: string; uuid?: string; subject?: string; date?: string }[];
            emails?: { messageId?: string; uuid?: string; subject?: string; date?: string }[];
          };
          const expectedSubject = readyEmailSubject(vehicle, returned);
          const threshold = claim.attempted_at ? new Date(claim.attempted_at).getTime() - 60_000 : 0;
          const match = [...(body.transactionalEmails ?? []), ...(body.emails ?? [])].find(
            (email) => email.subject === expectedSubject && (!email.date || new Date(email.date).getTime() >= threshold),
          );
          foundId = match?.messageId ?? match?.uuid ?? "";
        }
      }
      if (foundId) {
        await finish("Envoyé", foundId);
        return { caseId, emailStatus: "sent", message: "L’envoi précédent a été confirmé chez Brevo ; aucun doublon n’a été créé." };
      }
      return { caseId, emailStatus: "uncertain", message: "Résultat à vérifier : Brevo n’a pas confirmé l’envoi précédent. Aucune relance effectuée." };
    } catch (error) {
      console.error("Vérification Brevo impossible", error);
      return { caseId, emailStatus: "uncertain", message: "Résultat à vérifier : la vérification Brevo a été interrompue. Aucune relance effectuée." };
    }
  }

  if (!mail) {
    await finish("Échec", "", "Connexion e-mail non configurée");
    return { caseId, emailStatus: "error", message: MAIL_OFF };
  }
  const attemptId = claim.attempt_id!;
  const sent = await deliver(mail, {
    to: { email: claim.recipient!, name: claim.client_name! },
    company: "Carrosserie de Vendeville",
    subject: readyEmailSubject(vehicle, returned),
    text: readyEmailText(vehicle, returned),
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:28px;color:#17202a"><h1 style="font-size:22px;color:#1264a3">${returned ? "Véhicule restitué" : "Votre véhicule est prêt"}</h1><p>Bonjour ${escapeHtml(claim.client_name!)},</p><p>Votre <strong>${escapeHtml(claim.brand!)} ${escapeHtml(claim.model!)}</strong> (${escapeHtml(claim.plate!)}) ${returned ? "vous a bien été restitué" : "est prêt à être récupéré"}.</p><p>Carrosserie de Vendeville,<br>21 rue de Faches, 59175 Vendeville.</p><p>À bientôt !</p></div>`,
    tags: [`vehicule-pret-${caseId}`, `envoi-${attemptId}`],
    key: `vehicule-pret-${attemptId}`,
  });
  if (sent.status === "refused") {
    await finish("Échec", "", sent.reason);
    return { caseId, emailStatus: "error", message: `L’e-mail n’est pas parti : ${sent.reason}.` };
  }
  if (sent.status === "uncertain") {
    await finish("Résultat à vérifier", "", "Coupure ou réponse illisible après la demande d’envoi.");
    return { caseId, emailStatus: "uncertain", message: "Résultat à vérifier : la connexion a été interrompue. Aucune relance n’a été effectuée." };
  }
  await finish("Envoyé", sent.id);
  return { caseId, emailStatus: "sent", message: "E-mail remis au service d’envoi ; aucun doublon n’a été créé." };
}
