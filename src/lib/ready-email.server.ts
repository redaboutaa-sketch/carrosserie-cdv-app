import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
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

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}

function credentials() {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const brevoKey = process.env["BREVO_API_KEY"];
  return lovableKey && brevoKey ? { lovableKey, brevoKey } : null;
}

function headers(key: { lovableKey: string; brevoKey: string }, json = false) {
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${key.lovableKey}`,
    "X-Connection-Api-Key": key.brevoKey,
  };
}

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
    return { caseId, emailStatus: "already_sent", message: "Aucun doublon : Brevo a déjà accepté l’e-mail pour ce dossier." };
  if (claim.status === "in_progress")
    return { caseId, emailStatus: "in_progress", message: "Un envoi est déjà en cours ; aucun doublon n’a été créé." };
  if (claim.status === "not_ready")
    return { caseId, emailStatus: "not_ready", message: "Le devis validé et toutes les interventions terminées sont requis." };
  if (claim.status === "ignored")
    return { caseId, emailStatus: "ignored", message: "Aucun envoi automatique sur un dossier déjà restitué." };

  const key = credentials();
  const finish = async (status: "Envoyé" | "Échec" | "Résultat à vérifier", providerId = "", error = "", attemptId = claim.attempt_id!) => {
    const { error: finishError } = await supabase.rpc("finish_ready_email", {
      p_case: caseId,
      p_attempt: attemptId,
      p_status: status,
      p_provider_id: providerId,
      p_error: error,
    });
    if (finishError) console.error("Impossible d’enregistrer le résultat Brevo", finishError.message);
  };

  const vehicle = vehicleSchema.parse(claim);
  const returned = Boolean(claim.returned_at);
  if (claim.status === "uncertain") {
    if (!key || !claim.attempt_id)
      return { caseId, emailStatus: "uncertain", message: "Résultat à vérifier : la vérification Brevo est indisponible. Aucune relance effectuée." };
    try {
      let foundId = "";
      if (claim.provider_id) {
        const response = await fetch(
          `https://connector-gateway.lovable.dev/brevo/smtp/emails/${encodeURIComponent(claim.provider_id)}`,
          { headers: headers(key), redirect: "manual" },
        );
        if (response.ok) foundId = claim.provider_id;
      } else if (claim.recipient) {
        const response = await fetch(
          `https://connector-gateway.lovable.dev/brevo/smtp/emails?email=${encodeURIComponent(claim.recipient)}&limit=10&sort=desc`,
          { headers: headers(key), redirect: "manual" },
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

  if (!key) {
    await finish("Échec", "", "Connexion Brevo non configurée");
    return { caseId, emailStatus: "error", message: "Envoi indisponible : la connexion Brevo est incomplète." };
  }
  const attemptId = claim.attempt_id!;
  try {
    const response = await fetch("https://connector-gateway.lovable.dev/brevo/smtp/email", {
      method: "POST",
      redirect: "manual",
      headers: headers(key, true),
      body: JSON.stringify({
        sender: { name: "Carrosserie de Vendeville", email: "contact@carrosserie-cdv.fr" },
        replyTo: { email: "contact@carrosserie-cdv.fr", name: "Carrosserie de Vendeville" },
        to: [{ email: claim.recipient!, name: claim.client_name! }],
        subject: readyEmailSubject(vehicle, returned),
        textContent: readyEmailText(vehicle, returned),
        htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:28px;color:#17202a"><h1 style="font-size:22px;color:#1264a3">${returned ? "Véhicule restitué" : "Votre véhicule est prêt"}</h1><p>Bonjour ${escapeHtml(claim.client_name!)},</p><p>Votre <strong>${escapeHtml(claim.brand!)} ${escapeHtml(claim.model!)}</strong> (${escapeHtml(claim.plate!)}) ${returned ? "vous a bien été restitué" : "est prêt à être récupéré"}.</p><p>Carrosserie de Vendeville,<br>21 rue de Faches, 59175 Vendeville.</p><p>À bientôt !</p></div>`,
        tags: [`vehicule-pret-${caseId}`, `envoi-${attemptId}`],
      }),
    });
    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`Brevo request failed [${response.status}]: ${errorBody}`);
      const providerMessage = `Brevo a refusé l’envoi (${response.status}) : ${errorBody.slice(0, 300)}`;
      await finish("Échec", "", providerMessage);
      return { caseId, emailStatus: "error", message: `L’e-mail n’est pas parti. ${providerMessage}` };
    }
    const result = (await response.json()) as { messageId?: string };
    await finish("Envoyé", result.messageId ?? "");
    return { caseId, emailStatus: "sent", message: "Brevo a accepté l’e-mail ; aucun doublon n’a été créé." };
  } catch (error) {
    console.error("Résultat Brevo de fin de travaux incertain", error);
    await finish("Résultat à vérifier", "", "Coupure ou réponse illisible après la demande d’envoi.");
    return { caseId, emailStatus: "uncertain", message: "Résultat à vérifier : la connexion a été interrompue. Aucune relance n’a été effectuée." };
  }
}
