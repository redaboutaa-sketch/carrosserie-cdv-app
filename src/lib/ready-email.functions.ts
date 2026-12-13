import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readyEmailSubject, readyEmailText, taskStatuses } from "@/lib/workshop";

const inputSchema = z.object({
  taskId: z.uuid(),
  input: z.object({
    status: z.enum(taskStatuses),
    part: z.string().max(500),
    delivery_date: z.union([z.literal(""), z.iso.date()]),
    notes: z.string().max(3000),
  }),
});

const claimSchema = z.object({
  status: z.enum([
    "send",
    "ignored",
    "not_ready",
    "already_sent",
    "in_progress",
    "missing_recipient",
  ]),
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

export const updateTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: caseId, error: actionError } = await context.supabase.rpc("case_action", {
      p_action: "task_status",
      p_id: data.taskId,
      p_data: data.input,
    });
    if (actionError) throw new Error(actionError.message);

    const { data: rawClaim, error: claimError } = await context.supabase.rpc("claim_ready_email", {
      p_case: caseId,
    });
    if (claimError) {
      console.error("Impossible de préparer l’e-mail de fin de travaux", claimError.message);
      return {
        caseId,
        emailStatus: "error",
        message:
          "L’intervention est enregistrée, mais la notification client n’a pas pu être préparée.",
      };
    }

    const claim = claimSchema.parse(rawClaim);
    if (claim.status === "missing_recipient") {
      return {
        caseId,
        emailStatus: "missing_recipient",
        message:
          "Intervention enregistrée. Rattachez le dossier à une fiche client avec une adresse e-mail pour prévenir le client.",
      };
    }
    if (claim.status !== "send") return { caseId, emailStatus: claim.status };

    const attemptId = claim.attempt_id!;
    const finish = async (status: "Envoyé" | "Échec", providerId = "", error = "") => {
      const { error: finishError } = await context.supabase.rpc("finish_ready_email", {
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
      const message =
        "Intervention enregistrée, mais la connexion Brevo n’est pas encore disponible pour envoyer l’e-mail.";
      await finish("Échec", "", "Connexion Brevo non configurée");
      return { caseId, emailStatus: "error", message };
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
        message: `Intervention enregistrée, mais l’e-mail n’est pas parti. ${providerMessage}`,
      };
    }

    const result = (await response.json()) as { messageId?: string };
    await finish("Envoyé", result.messageId ?? "");
    return {
      caseId,
      emailStatus: "sent",
      message: "Intervention enregistrée et e-mail de fin de travaux envoyé au client.",
    };
  });
