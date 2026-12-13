import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { readyEmailSubject, readyEmailText } from "@/lib/workshop";

const claimSchema = z.object({
  status: z.enum(["send", "not_ready", "already_sent", "in_progress", "missing_recipient"]),
  attempt_id: z.uuid().optional(),
  case_id: z.uuid().optional(),
  recipient: z.email().optional(),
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

export async function sendReadyEmailForCase(supabase: SupabaseClient<Database>, caseId: string) {
  const { data: rawClaim, error: claimError } = await supabase.rpc("claim_ready_email", {
    p_case: caseId,
  });
  if (claimError) {
    console.error("Impossible de préparer l’e-mail de fin de travaux", claimError.message);
    return {
      caseId,
      emailStatus: "error",
      message: "La notification client n’a pas pu être préparée.",
    };
  }

  const claim = claimSchema.parse(rawClaim);
  if (claim.status === "missing_recipient") {
    return {
      caseId,
      emailStatus: "missing_recipient",
      message:
        "Rattachez le dossier à une fiche client avec une adresse e-mail pour prévenir le client.",
    };
  }
  if (claim.status === "already_sent") {
    return {
      caseId,
      emailStatus: "already_sent",
      message: "Aucun nouvel envoi : l’e-mail a déjà été envoyé pour ce dossier.",
    };
  }
  if (claim.status === "in_progress") {
    return {
      caseId,
      emailStatus: "in_progress",
      message: "Un envoi est déjà en cours pour ce dossier ; aucun doublon n’a été créé.",
    };
  }
  if (claim.status === "not_ready") {
    return {
      caseId,
      emailStatus: "not_ready",
      message: "Toutes les interventions doivent être terminées avant l’envoi.",
    };
  }

  const attemptId = claim.attempt_id!;
  const finish = async (status: "Envoyé" | "Échec", providerId = "", error = "") => {
    const { error: finishError } = await supabase.rpc("finish_ready_email", {
      p_case: caseId,
      p_attempt: attemptId,
      p_status: status,
      p_provider_id: providerId,
      p_error: error,
    });
    if (finishError)
      console.error("Impossible d’enregistrer le résultat Brevo", finishError.message);
  };

  const lovableKey = process.env["LOVABLE_API_KEY"];
  const brevoKey = process.env["BREVO_API_KEY"];
  if (!lovableKey || !brevoKey) {
    await finish("Échec", "", "Connexion Brevo non configurée");
    return {
      caseId,
      emailStatus: "error",
      message: "La connexion Brevo n’est pas encore disponible pour envoyer l’e-mail.",
    };
  }

  const vehicle = {
    client_name: claim.client_name!,
    plate: claim.plate!,
    brand: claim.brand!,
    model: claim.model!,
  };
  const response = await fetch("https://connector-gateway.lovable.dev/brevo/smtp/email", {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": brevoKey,
    },
    body: JSON.stringify({
      sender: { name: "Carrosserie de Vendeville", email: "contact@carrosserie-cdv.fr" },
      replyTo: { email: "contact@carrosserie-cdv.fr", name: "Carrosserie de Vendeville" },
      to: [{ email: claim.recipient!, name: claim.client_name! }],
      subject: readyEmailSubject(vehicle),
      textContent: readyEmailText(vehicle),
      htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:28px;color:#17202a"><h1 style="font-size:22px;color:#1264a3">Votre véhicule est prêt</h1><p>Bonjour ${escapeHtml(claim.client_name!)},</p><p>Votre <strong>${escapeHtml(claim.brand!)} ${escapeHtml(claim.model!)}</strong> (${escapeHtml(claim.plate!)}) est prêt à être récupéré.</p><p>Nous vous attendons à la <strong>Carrosserie de Vendeville</strong>,<br>21 rue de Faches, 59175 Vendeville.</p><p>À bientôt !</p></div>`,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`Brevo request failed [${response.status}]: ${errorBody}`);
    const providerMessage = `Brevo a refusé l’envoi (${response.status}) : ${errorBody.slice(0, 300)}`;
    await finish("Échec", "", providerMessage);
    return {
      caseId,
      emailStatus: "error",
      message: `L’e-mail n’est pas parti. ${providerMessage}`,
    };
  }

  const result = (await response.json()) as { messageId?: string };
  await finish("Envoyé", result.messageId ?? "");
  return {
    caseId,
    emailStatus: "sent",
    message: "E-mail de fin de travaux envoyé au client ; aucun doublon n’a été créé.",
  };
}
